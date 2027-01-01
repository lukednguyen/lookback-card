// Event pictures: a picture is shown whole or not at all, a few download at once, and a stalled download is cut short.
export const PICTURE_AT_ONCE = 4;
// No byte for this long: the download is cut short.
export const STALL_MS = 8_000;
// A download is cut short after this long in all.
export const PICTURE_LIMIT_MS = 60_000;

export type PictureReason =
  | "http"
  | "empty"
  | "type"
  | "truncated"
  | "stall"
  | "total"
  | "gone"
  | "left"
  | "network";

export class PictureError extends Error {
  readonly reason: PictureReason;

  constructor(reason: PictureReason) {
    super(`lookback-card: picture ${reason}`);
    this.reason = reason;
  }
}

// A JPEG is whole when it starts with FF D8 and ends with FF D9; zero bytes after the end are allowed.
export function jpegComplete(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return end >= 2 && bytes[end - 2] === 0xff && bytes[end - 1] === 0xd9;
}

// Downloads a picture and gives an object URL of it, only once every byte is there.
// `touched` runs on every byte; no byte for STALL_MS, or PICTURE_LIMIT_MS in all, cuts it short.
export async function downloadPicture(
  url: string,
  signal: AbortSignal,
  touched: () => void = () => undefined,
): Promise<string> {
  const ctl = new AbortController();
  const cut = (reason: PictureReason): void =>
    ctl.abort(new PictureError(reason));
  const outer = (): void => ctl.abort(signal.reason);
  if (signal.aborted) outer();
  else signal.addEventListener("abort", outer, { once: true });
  let stall = setTimeout(() => cut("stall"), STALL_MS);
  const total = setTimeout(() => cut("total"), PICTURE_LIMIT_MS);
  const touch = (): void => {
    clearTimeout(stall);
    stall = setTimeout(() => cut("stall"), STALL_MS);
    touched();
  };
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new PictureError("http");
    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) throw new PictureError("type");
    touch();
    const parts: Uint8Array[] = [];
    const reader = res.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        touch();
      }
    } else parts.push(new Uint8Array(await res.arrayBuffer()));
    const bytes = concat(parts);
    if (bytes.length === 0) throw new PictureError("empty");
    if (type.startsWith("image/jpeg") && !jpegComplete(bytes))
      throw new PictureError("truncated");
    return URL.createObjectURL(new Blob([bytes], { type }));
  } catch (err) {
    const reason: unknown = ctl.signal.reason;
    if (reason instanceof PictureError) throw reason;
    if (err instanceof PictureError) throw err;
    throw new PictureError("network");
  } finally {
    clearTimeout(stall);
    clearTimeout(total);
    signal.removeEventListener("abort", outer);
  }
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(
    new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)),
  );
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// Frees a picture's object URL; other links are left alone.
export function releasePicture(url: string | null | undefined): void {
  if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
}

export interface PictureJob {
  key: string;
  url: string;
  // Aborted when the tile's event is gone: a waiting or running download ends.
  gone: AbortSignal;
  // False when the tile left the near zone: a waiting download gives up its place.
  near(): boolean;
  // True when the tile is on screen: it goes before the tiles that are only near.
  inView(): boolean;
}

interface Ticket {
  job: PictureJob;
  ok(url: string): void;
  no(err: unknown): void;
}

interface Run {
  key: string;
  ctl: AbortController;
  last: number;
}

// Downloads in turn, at most PICTURE_AT_ONCE at once. Waiting costs no time limit.
export class PictureQueue {
  private waiting: Ticket[] = [];
  private readonly running = new Set<Run>();

  load(job: PictureJob): Promise<string> {
    return new Promise((ok, no) => {
      this.waiting.push({ job, ok, no });
      this.pump();
    });
  }

  // Running downloads with no byte for `ms` are cut short now; their keys are returned.
  abortIdle(ms: number): string[] {
    const now = Date.now();
    const keys: string[] = [];
    for (const run of this.running) {
      if (now - run.last < ms) continue;
      keys.push(run.key);
      run.ctl.abort(new PictureError("stall"));
    }
    return keys;
  }

  private pump(): void {
    while (this.running.size < PICTURE_AT_ONCE) {
      const next = this.pick();
      if (!next) return;
      this.start(next);
    }
  }

  // The waiting tile in view goes first, then the first one near; tiles gone or left give up here.
  private pick(): Ticket | null {
    this.waiting = this.waiting.filter((tk) => {
      if (tk.job.gone.aborted) {
        tk.no(new PictureError("gone"));
        return false;
      }
      if (!tk.job.near()) {
        tk.no(new PictureError("left"));
        return false;
      }
      return true;
    });
    const next = this.waiting.find((tk) => tk.job.inView()) ?? this.waiting[0];
    if (!next) return null;
    this.waiting = this.waiting.filter((tk) => tk !== next);
    return next;
  }

  private start(tk: Ticket): void {
    const run: Run = {
      key: tk.job.key,
      ctl: new AbortController(),
      last: Date.now(),
    };
    this.running.add(run);
    const gone = (): void => run.ctl.abort(new PictureError("gone"));
    tk.job.gone.addEventListener("abort", gone, { once: true });
    downloadPicture(tk.job.url, run.ctl.signal, () => {
      run.last = Date.now();
    })
      .then(tk.ok, tk.no)
      .finally(() => {
        tk.job.gone.removeEventListener("abort", gone);
        this.running.delete(run);
        this.pump();
      });
  }
}
