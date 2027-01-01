import type { EngineEvent } from "./engine";

// Same frame callback for every engine and for the measuring recorder.
export function watchFrames(
  video: HTMLVideoElement,
  onFrame: (nowMs: number, mediaTime?: number) => void,
): () => void {
  let active = true;
  let id = 0;
  const loop = (now: number, meta?: VideoFrameCallbackMetadata): void => {
    if (!active) return;
    onFrame(now, meta?.mediaTime);
    id = video.requestVideoFrameCallback(loop);
  };
  id = video.requestVideoFrameCallback(loop);
  return () => {
    active = false;
    video.cancelVideoFrameCallback(id);
  };
}

// Delay is measured against a running floor, so a slow buffer shows as growing lag.
export class LagTracker {
  private prev: [number, number] | null = null;
  private floor: number | null = null;
  private floorAt: number | null = null;
  private recent: [number, number][] = [];
  private moved = false;

  // `end`: buffered end in seconds, `at`: now in seconds.
  sample(end: number, at: number): void {
    const p = this.prev;
    this.moved = p !== null && end > p[0];
    if (p && (end < p[0] - 0.5 || end - p[0] - (at - p[1]) < -2)) {
      this.floor = null;
      this.recent = [];
    }
    this.prev = [end, at];
    const s = at - end;
    this.floor =
      this.floor === null
        ? s
        : Math.min(s, this.floor + 0.001 * (at - (this.floorAt ?? at)));
    this.floorAt = at;
    this.recent = this.recent.filter((x) => x[0] > at - 3);
    this.recent.push([at, s]);
  }

  // Seconds buffered behind the picture: the delay above the floor, less the position in the buffer.
  behind(at: number, position: number): number | null {
    return this.floor === null ? null : at - this.floor - position;
  }

  // True when the buffer end moved forward at the last sample.
  get arriving(): boolean {
    return this.moved;
  }

  get floorValue(): number | null {
    return this.floor;
  }

  lag(): number {
    if (this.floor === null || this.recent.length === 0) return 0;
    const sorted = this.recent.map((x) => x[1]).sort((a, b) => a - b);
    return Math.max(0, (sorted[sorted.length >> 1] ?? 0) - this.floor);
  }
}

// Plays the video; on NotAllowedError mutes and retries once. Returns false only when still refused.
export async function playSafely(video: HTMLVideoElement): Promise<boolean> {
  try {
    await video.play();
    return true;
  } catch (err) {
    if (errorName(err) !== "NotAllowedError") return true;
  }
  video.muted = true;
  try {
    await video.play();
    return true;
  } catch {
    return false;
  }
}

function errorName(err: unknown): string {
  if (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    typeof err.name === "string"
  ) {
    return err.name;
  }
  return "";
}

// Emits firstframe, stall, resume, lag and media error for one video element.
export class FrameMonitor {
  private readonly video: HTMLVideoElement;
  private readonly emit: (e: EngineEvent) => void;
  private readonly withLag: boolean;
  private readonly lagTracker = new LagTracker();
  private stopFrames: (() => void) | null = null;
  private stallTimer: ReturnType<typeof setInterval> | null = null;
  // A picture is visible once: from any presented frame, paused or not, or from currentTime moving.
  private presented = false;
  private lastTime = 0;
  private lagTimer: ReturnType<typeof setInterval> | null = null;
  private lastFrameAt = 0;
  private seen = false;
  private inStall = false;
  private readonly onWaiting = (): void => {
    if (this.seen && !this.inStall) this.stallNow();
  };
  private readonly onMediaError = (): void => {
    this.emit({ type: "error", reason: "media" });
  };

  constructor(
    video: HTMLVideoElement,
    emit: (e: EngineEvent) => void,
    withLag: boolean,
  ) {
    this.video = video;
    this.emit = emit;
    this.withLag = withLag;
  }

  start(): void {
    this.stopFrames = watchFrames(this.video, (now) => this.onFrame(now));
    this.video.addEventListener("waiting", this.onWaiting);
    this.video.addEventListener("error", this.onMediaError);
    this.stallTimer = setInterval(() => {
      this.checkMoving();
      this.checkStall();
    }, 250);
    if (this.withLag) this.lagTimer = setInterval(() => this.sampleLag(), 1000);
  }

  stop(): void {
    this.stopFrames?.();
    this.stopFrames = null;
    this.video.removeEventListener("waiting", this.onWaiting);
    this.video.removeEventListener("error", this.onMediaError);
    if (this.stallTimer !== null) clearInterval(this.stallTimer);
    if (this.lagTimer !== null) clearInterval(this.lagTimer);
    this.stallTimer = null;
    this.lagTimer = null;
  }

  private presentOnce(): void {
    if (this.presented) return;
    this.presented = true;
    this.emit({ type: "presented" });
  }

  // Without frame callbacks, a moving currentTime shows the picture.
  private checkMoving(): void {
    const t = this.video.currentTime;
    if (t > this.lastTime) this.presentOnce();
    this.lastTime = t;
  }

  private onFrame(now: number): void {
    this.presentOnce();
    this.lastFrameAt = now;
    if (!this.seen) {
      if (this.video.paused) return;
      this.seen = true;
      this.emit({ type: "firstframe" });
      return;
    }
    if (this.inStall) {
      this.inStall = false;
      this.emit({ type: "resume" });
    }
  }

  private checkStall(): void {
    if (!this.seen || this.inStall || this.video.paused) return;
    if (performance.now() - this.lastFrameAt > 1000) this.stallNow();
  }

  private stallNow(): void {
    this.inStall = true;
    this.emit({ type: "stall" });
  }

  bufferBehind(): number | null {
    return this.lagTracker.behind(Date.now() / 1000, this.video.currentTime);
  }

  // Readout values: the floor, buffered seconds ahead of the picture, and the lag.
  debugStats(): { floor: number | null; ahead: number | null; lag: number } {
    const b = this.video.buffered;
    const ahead =
      b.length === 0 ? null : b.end(b.length - 1) - this.video.currentTime;
    return {
      floor: this.lagTracker.floorValue,
      ahead,
      lag: this.lagTracker.lag(),
    };
  }

  private sampleLag(): void {
    const b = this.video.buffered;
    if (b.length === 0) return;
    this.lagTracker.sample(b.end(b.length - 1), Date.now() / 1000);
    this.emit({
      type: "lag",
      seconds: this.lagTracker.lag(),
      arriving: this.lagTracker.arriving,
    });
  }
}
