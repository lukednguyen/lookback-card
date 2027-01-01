import { HlsSource, hlsSupported } from "../recordings/hls-source";
import type { Piece } from "../recordings/pieces";
import { FILM_SLOTS, type Slot, slotOrder, slotTimes } from "./slots";

const CELL_W = 160;
const CELL_H = 90;
const MAX_CELLS = 120;
const SLOT_MS = 6000;
const PREVIEW_WAIT_MS = 3000;

export interface FilmCell {
  canvas: HTMLCanvasElement;
  // Wall time the cell stands for: its eighth of the window.
  t0: number;
  t1: number;
}

// One strip window: pictures are taken from one-second VODs through `video`, a hidden element.
export interface FilmJob {
  key: string;
  camera: string;
  w0: number;
  w1: number;
  segs: Piece[];
  recDelay: number;
  video: HTMLVideoElement;
  // Resolves when the clip preview shows its first frame, or after a wait; the slots start then.
  ready: Promise<void>;
  vodPath(start: number): string;
  sign(path: string): Promise<string>;
}

// Eight pictures across the window, one VOD of one second per slot, from the middle outwards.
// Pictures are kept by second, so a pan takes only the new slots. Failed slots are retried once.
export class ClipFilm {
  private readonly pictures = new Map<string, FilmCell>();
  private key = "";
  private job: FilmJob | null = null;
  private ctl: AbortController | null = null;
  // The last run; a new run starts only after it has settled, as both use the one video.
  private tail: Promise<void> = Promise.resolve();
  private readonly changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  // The page hidden stops the film; shown again it goes on with the slots still missing.
  private readonly onVisible = (): void => {
    if (!document.hidden && this.job) this.begin(this.job);
  };

  get cells(): FilmCell[] {
    return [...this.pictures.values()];
  }

  // A window already filmed, or being filmed, is not filmed again.
  start(job: FilmJob): void {
    if (job.key === this.key) return;
    this.key = job.key;
    this.job = job;
    document.addEventListener("visibilitychange", this.onVisible);
    this.begin(job);
  }

  // Stops the film for good (dialog closed); a new window starts it again.
  abort(): void {
    this.ctl?.abort();
    this.ctl = null;
    this.job = null;
    this.key = "";
    document.removeEventListener("visibilitychange", this.onVisible);
  }

  reset(): void {
    this.abort();
    this.pictures.clear();
  }

  private begin(job: FilmJob): void {
    this.ctl?.abort();
    const ctl = new AbortController();
    this.ctl = ctl;
    this.tail = this.tail
      .then(() => this.run(job, ctl.signal))
      .catch(() => undefined);
  }

  private async run(job: FilmJob, signal: AbortSignal): Promise<void> {
    if (signal.aborted || !hlsSupported()) return;
    try {
      await untilAborted(job.ready, signal);
    } catch {
      return;
    }
    const slots = slotTimes(job.w0, job.w1, job.segs, FILM_SLOTS);
    const todo = slotOrder(FILM_SLOTS)
      .map((i) => slots[i])
      .filter(
        (s): s is Slot & { at: number } => s !== undefined && s.at !== null,
      );
    const failed: (Slot & { at: number })[] = [];
    for (const s of todo) {
      if (!this.live(signal)) return;
      if (!(await this.take(job, s, signal))) failed.push(s);
    }
    for (const s of failed) {
      if (!this.live(signal)) return;
      await this.take(job, s, signal);
    }
  }

  // Not stopped: the film is still wanted and the page is shown.
  private live(signal: AbortSignal): boolean {
    return !signal.aborted && !document.hidden;
  }

  // Places the picture of a slot: from the kept pictures, or one new VOD. False when it failed.
  private async take(
    job: FilmJob,
    s: Slot & { at: number },
    signal: AbortSignal,
  ): Promise<boolean> {
    const second = Math.floor(s.at);
    const key = `${job.camera}|${second}`;
    const kept = this.pictures.get(key)?.canvas;
    const canvas = kept ?? (await this.grab(job, second, signal));
    if (!this.live(signal) || !canvas) return false;
    this.pictures.delete(key);
    this.pictures.set(key, { canvas, t0: s.t0, t1: s.t1 });
    if (this.pictures.size > MAX_CELLS)
      this.pictures.delete(this.pictures.keys().next().value ?? key);
    this.changed();
    return true;
  }

  // One-second VOD at `second` (wall time), read through the hls source on the hidden video.
  // Gives up after SLOT_MS, or on a blank frame.
  private async grab(
    job: FilmJob,
    second: number,
    signal: AbortSignal,
  ): Promise<HTMLCanvasElement | null> {
    const ctl = new AbortController();
    const stop = (): void => ctl.abort();
    signal.addEventListener("abort", stop, { once: true });
    const timer = setTimeout(stop, SLOT_MS);
    const video = job.video;
    let src: HlsSource | null = null;
    try {
      // The VOD of the recording starts `recDelay` seconds later than the wall time.
      const start = Math.floor(second + job.recDelay);
      const path = job.vodPath(start);
      const url = await untilAborted(job.sign(path), ctl.signal);
      if (ctl.signal.aborted) return null;
      src = new HlsSource(video, {
        url,
        path,
        sign: job.sign,
        startPos: () => 0,
        rate: () => 1,
        wallAt: (p) => p,
        wanted: () => 0,
        onParsed: () => undefined,
        onReady: () => undefined,
        onDead: () => undefined,
        maxBuffer: 2,
      });
      await waitFor(video, "loadeddata", ctl.signal);
      // WebKit paints an empty frame on the first seek after loadeddata; the half second is seeked to.
      video.currentTime = 0.5;
      await waitFor(video, "seeked", ctl.signal);
      await nextFrame(video, ctl.signal);
      if (ctl.signal.aborted) return null;
      const canvas = document.createElement("canvas");
      canvas.width = CELL_W;
      canvas.height = CELL_H;
      const g = canvas.getContext("2d");
      if (!g) return null;
      g.drawImage(video, 0, 0, CELL_W, CELL_H);
      return isBlank(g.getImageData(0, 0, CELL_W, CELL_H).data) ? null : canvas;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      // Only a source this grab attached is taken off the shared video.
      if (src) {
        src.destroy();
        video.removeAttribute("src");
        video.load();
      }
    }
  }
}

// True when no sampled pixel is visible and lighter than near-black: an unpainted frame.
export function isBlank(data: Uint8ClampedArray): boolean {
  for (let o = 0; o < data.length; o += 4 * 37) {
    const lit = Math.max(data[o] ?? 0, data[o + 1] ?? 0, data[o + 2] ?? 0);
    if ((data[o + 3] ?? 0) > 0 && lit > 8) return false;
  }
  return true;
}

// Rejects as soon as the signal aborts, whatever the promise is still waiting for.
export function untilAborted<T>(
  p: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error("abort"));
  return new Promise((ok, no) => {
    const abort = (): void => no(new Error("abort"));
    signal.addEventListener("abort", abort, { once: true });
    p.then(ok, no).finally(() => signal.removeEventListener("abort", abort));
  });
}

// Safari can report `seeked` before the frame is painted: wait for a presented frame, at most 300 ms.
// An abort ends the wait at once.
function nextFrame(pv: HTMLVideoElement, signal: AbortSignal): Promise<void> {
  return new Promise((ok) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      ok();
    };
    const timer = setTimeout(done, 300);
    signal.addEventListener("abort", done, { once: true });
    if ("requestVideoFrameCallback" in pv) pv.requestVideoFrameCallback(done);
    else requestAnimationFrame(() => requestAnimationFrame(done));
  });
}

// Waits for one media event; rejects on abort. The caller's timer ends the wait.
function waitFor(
  el: HTMLMediaElement,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((ok, no) => {
    const clean = (): void => {
      el.removeEventListener(name, done);
      signal.removeEventListener("abort", abort);
    };
    const done = (): void => {
      clean();
      ok();
    };
    const abort = (): void => {
      clean();
      no(new Error("abort"));
    };
    el.addEventListener(name, done);
    signal.addEventListener("abort", abort, { once: true });
  });
}

// Resolves when the preview has a frame, or after PREVIEW_WAIT_MS.
export function previewReady(v: HTMLVideoElement): Promise<void> {
  if (v.readyState >= 2) return Promise.resolve();
  return new Promise((ok) => {
    const done = (): void => {
      clearTimeout(timer);
      v.removeEventListener("loadeddata", done);
      ok();
    };
    const timer = setTimeout(done, PREVIEW_WAIT_MS);
    v.addEventListener("loadeddata", done);
  });
}
