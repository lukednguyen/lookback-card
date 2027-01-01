import { vi as t } from "../strings";

// Larger clips are not read into memory: the browser downloads them instead.
export const MAX_CLIP_BYTES = 120 * 1048576;

export type ClipState = "pick" | "prep" | "ready" | "err";

export interface ClipHost {
  changed(): void;
  // The clip is finished: the dialog closes and `text` is shown on the card.
  finished(text: string): void;
  // Hands the signed URL to the browser's download.
  download(url: string, name: string): void;
}

// The browser can share a file of this kind; the button then shares instead of downloading.
export function canShareVideo(): boolean {
  try {
    const f = new File([new Uint8Array(1)], "x.mp4", { type: "video/mp4" });
    return !!navigator.share && navigator.canShare({ files: [f] });
  } catch {
    return false;
  }
}

export function anchorDownload(url: string, name: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

// Fetches one clip and holds it until the user shares or saves it. Cancel aborts the request.
export class ClipDownload {
  state: ClipState = "pick";
  bytes = 0;
  msg = "";
  file: File | null = null;
  private ctl: AbortController | null = null;
  private readonly host: ClipHost;

  constructor(host: ClipHost) {
    this.host = host;
  }

  // `path` is the recording download path; `sign` turns it into a signed URL.
  async save(
    path: string,
    name: string,
    sign: (path: string) => Promise<string>,
    canShare: boolean,
  ): Promise<void> {
    const ctl = new AbortController();
    this.ctl = ctl;
    this.state = "prep";
    this.bytes = 0;
    this.msg = "";
    this.file = null;
    this.host.changed();
    let url: string;
    try {
      url = await sign(path);
    } catch {
      return this.fail(t.clipLoadFailed);
    }
    if (ctl.signal.aborted) return;
    if (!canShare) return this.handToBrowser(url, name, t.clipToDownloads);
    let res: Response;
    try {
      res = await fetch(url, { signal: ctl.signal });
    } catch {
      if (!ctl.signal.aborted) this.fail(t.clipLoadFailed);
      return;
    }
    if (ctl.signal.aborted) return;
    if (!res.ok) return this.fail(t.clipHttpFailed(res.status));
    if (!/^video\//.test(res.headers.get("content-type") ?? ""))
      return this.fail(t.clipNotVideo);
    const reader = res.body?.getReader();
    if (!reader) return this.fail(t.clipInterrupted);
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let n = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (ctl.signal.aborted) {
          await reader.cancel();
          return;
        }
        chunks.push(value);
        n += value.byteLength;
        this.bytes = n;
        this.host.changed();
        if (n > MAX_CLIP_BYTES) {
          ctl.abort();
          await reader.cancel();
          return this.handToBrowser(url, name, t.clipToDownloads);
        }
      }
    } catch {
      if (!ctl.signal.aborted) this.fail(t.clipInterrupted);
      return;
    }
    if (!n) return this.fail(t.clipEmpty);
    this.file = new File(chunks, name, { type: "video/mp4" });
    this.state = "ready";
    this.host.changed();
  }

  // Stops the request and goes back to the range.
  cancel(): void {
    this.ctl?.abort();
    this.file = null;
    this.state = "pick";
    this.msg = "";
    this.host.changed();
  }

  // Shares the file from the tap. A cancelled share is silent.
  share(): void {
    const f = this.file;
    if (!f) return;
    navigator.share({ files: [f] }).then(
      () => this.host.finished(t.clipDone),
      (e: unknown) => {
        if ((e as { name?: string } | null)?.name === "AbortError") return;
        this.msg = t.clipSaveFailed;
        this.host.changed();
      },
    );
  }

  private fail(text: string): void {
    this.state = "err";
    this.msg = text;
    this.file = null;
    this.host.changed();
  }

  private handToBrowser(url: string, name: string, text: string): void {
    this.host.download(url, name);
    this.host.finished(text);
  }
}
