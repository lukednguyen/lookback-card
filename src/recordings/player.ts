import { pathPart } from "../ha";
import { playSafely, watchFrames } from "../live/frames";
import { vi } from "../strings";
import { Arrival, frameTime, shownPos } from "./arrive";
import { FreezeLadder } from "./freeze";
import { HlsSource, hlsSupported } from "./hls-source";
import { jumpNote } from "./jump-note";
import {
  cap,
  nearestPiece,
  type Piece,
  playLen,
  playWindow,
  posAt,
  reconcile,
  timeAt,
} from "./pieces";
import type { RecordingStore } from "./store";

const BUSY_MS = 300;
const REOPEN_MS = 60000;
// Playback with no progress for this long starts the stall clock; the stall shows after 20 s more.
const NO_PROGRESS_MS = 1500;
const STALL_MS = 20000;
// The jump notice goes this long after the picture of the new place is on screen.
const JUMP_SHOW_MS = 4000;
const ARRIVE_EVENTS = ["seeked", "playing", "canplay"] as const;

export interface PlayerDeps {
  store: RecordingStore;
  instanceId: string;
  camera: string;
  recDelay: number;
  onChange(): void;
}

// Plays the recordings of one camera in one video element. Live never uses it.
export class RecordingPlayer {
  busy = false;
  failed = false;
  stalled = false;
  message: string | null = null;
  rate = 1;
  private readonly video: HTMLVideoElement;
  private readonly deps: PlayerDeps;
  private source: HlsSource | null = null;
  private pieces: Piece[] = [];
  // Window of the last load, in wall time.
  private a = 0;
  private b = 0;
  // Wall time asked for, used until the manifest is in.
  private t = 0;
  private ready = false;
  private autoplay = false;
  private lastOpen = -Infinity;
  private gen = 0;
  private stopped = false;
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  private frameAt: number | null = null;
  private stopFrames: (() => void) | null = null;
  private readonly ladder = new FreezeLadder();
  private lastTime = -1;
  private progressAt = 0;
  private stallSince: number | null = null;
  // Media time of the last presented frame; null until one is seen.
  private framePos: number | null = null;
  private readonly arrival = new Arrival();
  // The jump notice while it is the message; it goes once its time is up.
  private jumpText: string | null = null;
  private jumpClearAt: number | null = null;
  private jumpArrived = false;
  // Readout values: the last raw frame time and what the playlist parse changed.
  private rawMedia: number | null = null;
  private parsed = {
    before: null as number | null,
    after: null as number | null,
    diff: null as number | null,
  };

  private readonly onWaiting = (): void => {
    if (this.busyTimer !== null) return;
    this.busyTimer = setTimeout(() => {
      this.busyTimer = null;
      this.setBusy(true);
    }, BUSY_MS);
  };
  private readonly onPlaying = (): void => {
    if (this.busyTimer !== null) clearTimeout(this.busyTimer);
    this.busyTimer = null;
    this.setBusy(false);
  };
  private readonly onEnded = (): void => {
    if (!this.stopped) void this.load(this.b + 1, true);
  };
  private readonly onSeeking = (): void => {
    this.framePos = this.video.currentTime;
  };
  private readonly onArrive = (): void => {
    this.arrive(performance.now());
  };

  constructor(video: HTMLVideoElement, deps: PlayerDeps) {
    this.video = video;
    this.deps = deps;
    video.addEventListener("waiting", this.onWaiting);
    video.addEventListener("playing", this.onPlaying);
    video.addEventListener("canplay", this.onPlaying);
    video.addEventListener("seeked", this.onPlaying);
    video.addEventListener("ended", this.onEnded);
    video.addEventListener("seeking", this.onSeeking);
    for (const e of ARRIVE_EVENTS) video.addEventListener(e, this.onArrive);
    if ("requestVideoFrameCallback" in video)
      this.stopFrames = watchFrames(video, (now, mediaTime) => {
        this.frameAt = now;
        if (mediaTime !== undefined) this.rawMedia = mediaTime;
        if (mediaTime !== undefined && !video.seeking)
          this.framePos = frameTime(mediaTime, video.currentTime);
      });
  }

  get paused(): boolean {
    return this.video.paused;
  }

  // Wall time of the shown frame.
  time(): number {
    if (!this.ready) return this.t;
    if (this.arrival.wanted !== null) return this.arrival.wanted;
    return timeAt(
      this.pieces,
      shownPos(
        this.video.currentTime,
        this.framePos,
        this.video.paused || this.video.seeking,
        this.video.playbackRate,
      ),
    );
  }

  // Opens the recording at wall time `at`. Inside the loaded window it only seeks.
  async load(at: number, autoplay: boolean): Promise<void> {
    if (this.stopped) return;
    this.clearJump();
    this.autoplay = autoplay;
    this.t = at;
    if (this.ready && at >= this.a && at < this.b - 15) {
      this.arrival.aim(at, performance.now());
      this.video.currentTime = posAt(this.pieces, at);
      if (autoplay) void playSafely(this.video);
      return;
    }
    const gen = ++this.gen;
    this.releaseSource();
    this.failed = false;
    this.stalled = false;
    this.stallSince = null;
    this.message = null;
    this.setBusy(true);
    try {
      const store = this.deps.store;
      const min = store.min;
      if (min === null) {
        this.nothing();
        return;
      }
      const now = Date.now() / 1000;
      const { a, b, ra, rb } = playWindow(at, min, now, this.deps.recDelay);
      const spans = await store.recordings(ra, rb);
      if (gen !== this.gen) return;
      const pieces = cap(spans, this.deps.recDelay, ra, rb).sort(
        (x, y) => x[0] - y[0],
      );
      if (pieces.length === 0) {
        this.nothing();
        return;
      }
      this.a = a;
      this.b = b;
      this.pieces = pieces;
      if (!pieces.some(([s, e]) => at >= s && at < e)) {
        this.t = nearestPiece(pieces, at);
        this.showJump(jumpNote(at, this.t));
      }
      this.arrival.aim(this.t, performance.now());
      const path = `/api/frigate/${pathPart(this.deps.instanceId)}/vod/${pathPart(this.deps.camera)}/start/${pathPart(ra)}/end/${pathPart(rb)}/index.m3u8`;
      const url = await store.sign(path);
      if (gen !== this.gen) return;
      if (!hlsSupported()) throw new Error("hls.js is not supported");
      this.source = new HlsSource(this.video, {
        url,
        path,
        sign: (p) => store.sign(p),
        startPos: () => posAt(this.pieces, this.time()),
        rate: () => this.rate,
        wallAt: (pos) => timeAt(this.pieces, pos),
        wanted: () => this.time(),
        onParsed: (total) => {
          const before = this.pieces[0]?.[0] ?? null;
          const sum = this.pieces.reduce((n, p) => n + playLen(p), 0);
          this.pieces = reconcile(this.pieces, total);
          this.parsed = {
            before,
            after: this.pieces[0]?.[0] ?? null,
            diff: total - sum,
          };
        },
        onReady: () => this.onReady(),
        onDead: () => this.onDead(),
      });
      this.deps.onChange();
    } catch (err) {
      if (gen !== this.gen) return;
      console.error("lookback-card", err);
      this.fail();
    }
  }

  // Seeks inside the loaded window while the user drags. Never loads.
  peek(at: number): void {
    this.arrival.clear();
    if (this.clearJump()) this.deps.onChange();
    if (!this.ready || at < this.a || at >= this.b - 15) return;
    this.video.currentTime = posAt(this.pieces, at);
  }

  play(): void {
    this.arrival.clear();
    void playSafely(this.video);
  }

  pause(): void {
    this.arrival.clear();
    this.video.pause();
  }

  setRate(rate: number): void {
    this.rate = rate;
    this.video.playbackRate = rate;
    this.source?.setRate(rate);
  }

  retry(): void {
    void this.load(this.time(), true);
  }

  // Called on every tick while recording and not dragging: watches progress and frames.
  watch(now: number): void {
    this.followJump(now);
    this.arrive(now);
    const at = this.video.currentTime;
    if (this.video.paused || !this.ready || this.busy) {
      this.progressAt = now;
      this.lastTime = at;
      this.clearStall();
      return;
    }
    if (at !== this.lastTime) {
      this.lastTime = at;
      this.progressAt = now;
      this.clearStall();
    } else if (
      this.stallSince === null &&
      now - this.progressAt >= NO_PROGRESS_MS
    ) {
      this.stallSince = now;
    }
    if (
      this.stallSince !== null &&
      !this.stalled &&
      now - this.stallSince >= STALL_MS
    ) {
      this.stalled = true;
      this.message = vi.networkRetry;
      this.deps.onChange();
    }
    // While a seek is wanted, the freeze ladder waits: the picture is not yet where the user asked.
    if (this.arrival.wanted !== null) return;
    const action = this.ladder.check(now, this.frameAt);
    if (action === "nudge") this.video.currentTime = at + 0.05;
    else if (action === "reload") {
      void this.load(this.time(), true);
      this.message = vi.freezeReload;
      this.deps.onChange();
    } else if (action === "warn") {
      this.stalled = true;
      this.message = vi.freezeReload;
      this.deps.onChange();
    }
  }

  // Ends the player for good: hls, timers and listeners.
  stop(): void {
    this.stopped = true;
    this.clearJump();
    this.gen++;
    this.releaseSource();
    if (this.busyTimer !== null) clearTimeout(this.busyTimer);
    this.busyTimer = null;
    this.stopFrames?.();
    this.stopFrames = null;
    this.video.removeEventListener("waiting", this.onWaiting);
    this.video.removeEventListener("playing", this.onPlaying);
    this.video.removeEventListener("canplay", this.onPlaying);
    this.video.removeEventListener("seeked", this.onPlaying);
    this.video.removeEventListener("ended", this.onEnded);
    this.video.removeEventListener("seeking", this.onSeeking);
    for (const e of ARRIVE_EVENTS)
      this.video.removeEventListener(e, this.onArrive);
    this.video.removeAttribute("src");
    this.busy = false;
  }

  private onReady(): void {
    if (this.ready) return;
    this.ready = true;
    if (this.autoplay) void playSafely(this.video);
    this.deps.onChange();
  }

  // The reference card reloads once a minute before it shows a failure.
  private onDead(): void {
    const at = this.time();
    this.source = null;
    this.ready = false;
    const now = Date.now();
    if (!this.stopped && now - this.lastOpen >= REOPEN_MS) {
      this.lastOpen = now;
      void this.load(at, this.autoplay);
      return;
    }
    this.fail();
  }

  private clearStall(): void {
    this.stallSince = null;
    if (!this.stalled) return;
    this.stalled = false;
    if (this.message === vi.networkRetry) this.message = null;
    this.deps.onChange();
  }

  // Values for the timing readout; see src/debug/readout.ts.
  debugInfo(): {
    wanted: number | null;
    currentTime: number;
    mediaTime: number | null;
    startBefore: number | null;
    startAfter: number | null;
    lengthDiff: number | null;
    reseeks: number;
    ahead: number | null;
  } {
    const v = this.video;
    const b = v.buffered;
    return {
      wanted: this.arrival.wanted,
      currentTime: v.currentTime,
      mediaTime: this.rawMedia,
      startBefore: this.parsed.before,
      startAfter: this.parsed.after,
      lengthDiff: this.parsed.diff,
      reseeks: this.arrival.tries,
      ahead: b.length === 0 ? null : b.end(b.length - 1) - v.currentTime,
    };
  }

  private showJump(note: string | null): void {
    if (note === null) return;
    this.message = note;
    this.jumpText = note;
    this.jumpArrived = false;
    this.jumpClearAt = performance.now() + JUMP_SHOW_MS;
  }

  // Ends the jump notice: at once on a seek or stop, else JUMP_SHOW_MS after the picture arrives.
  // Returns true when it removed the message.
  private clearJump(): boolean {
    const removed = this.jumpText !== null && this.message === this.jumpText;
    if (removed) this.message = null;
    this.jumpText = null;
    this.jumpClearAt = null;
    return removed;
  }

  private followJump(now: number): void {
    if (this.jumpText === null) return;
    // A newer message took its place: the notice does not come back.
    if (this.message !== this.jumpText) {
      this.jumpText = null;
      this.jumpClearAt = null;
      return;
    }
    if (!this.jumpArrived && this.ready && this.arrival.wanted === null) {
      this.jumpArrived = true;
      this.jumpClearAt = now + JUMP_SHOW_MS;
    }
    if (this.jumpClearAt !== null && now >= this.jumpClearAt) {
      this.clearJump();
      this.deps.onChange();
    }
  }

  // Re-seeks to the wanted time until the video shows it (see arrive.ts).
  private arrive(ms: number): void {
    const want = this.arrival.wanted;
    if (!this.ready || want === null) return;
    const action = this.arrival.check(
      ms,
      timeAt(this.pieces, this.video.currentTime),
      this.video.seeking,
      this.video.paused,
      this.video.playbackRate,
    );
    if (action === "seek") this.video.currentTime = posAt(this.pieces, want);
  }

  private releaseSource(): void {
    this.framePos = null;
    this.source?.destroy();
    this.source = null;
    this.ready = false;
    this.pieces = [];
  }

  private setBusy(on: boolean): void {
    this.busy = on;
    this.deps.onChange();
  }

  private nothing(): void {
    this.busy = false;
    this.message = vi.noRecording;
    this.deps.onChange();
  }

  private fail(): void {
    this.busy = false;
    this.failed = true;
    this.message = vi.openFailed;
    this.deps.onChange();
  }
}
