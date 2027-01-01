import type { ErrorData, LevelDetails } from "hls.js";
import Hls from "hls.js/light";

// Retry policy of the reference card (HLS_POL), for manifest, playlist and fragment loads.
const POLICY = {
  default: {
    maxTimeToFirstByteMs: 10000,
    maxLoadTimeMs: 60000,
    timeoutRetry: { maxNumRetry: 3, retryDelayMs: 0, maxRetryDelayMs: 0 },
    errorRetry: {
      maxNumRetry: 6,
      retryDelayMs: 1000,
      maxRetryDelayMs: 8000,
      backoff: "exponential" as const,
    },
  },
};
const RESIGN_MS = 60000;
const NET_FIRST_MS = 1000;
const NET_MAX_MS = 15000;
const BUFFER_S = 90;

export interface HlsSourceDeps {
  // Signed URL of the first load; `path` is the unsigned path, signed again on 401 or 403.
  url: string;
  path: string;
  sign(path: string): Promise<string>;
  // Playhead position (VOD seconds) to start from.
  startPos(): number;
  rate(): number;
  // Wall time of a VOD position, and the wall time wanted; both used by the start nudge.
  wallAt(pos: number): number;
  wanted(): number;
  // Gets the manifest length before the start is chosen.
  onParsed(totalSeconds: number): void;
  // Called after the load has started at the start position.
  onReady(): void;
  // Called once after a fatal error; the source is already destroyed.
  onDead(): void;
  // Seconds buffered ahead; the recording default is 90.
  maxBuffer?: number;
}

export function hlsSupported(): boolean {
  return Hls.isSupported();
}

// One hls.js session on a recording VOD. Live never uses it.
export class HlsSource {
  private readonly video: HTMLVideoElement;
  private readonly deps: HlsSourceDeps;
  private readonly hls: Hls;
  private auth: string;
  private parsed = false;
  private dead = false;
  private recovered = false;
  private signedAt = -Infinity;
  private delay = NET_FIRST_MS;
  private readonly cap: number;
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(video: HTMLVideoElement, deps: HlsSourceDeps) {
    this.video = video;
    this.deps = deps;
    this.auth = deps.url;
    this.cap = deps.maxBuffer ?? BUFFER_S;
    video.disableRemotePlayback = true;
    const rate = deps.rate();
    this.hls = new Hls({
      autoStartLoad: false,
      backBufferLength: 40,
      lowLatencyMode: false,
      progressive: false,
      enableWorker: false,
      preferManagedMediaSource: true,
      manifestLoadPolicy: POLICY,
      playlistLoadPolicy: POLICY,
      fragLoadPolicy: POLICY,
      startPosition: Math.max(0, deps.startPos()),
      maxBufferLength: Math.min(30 * rate, this.cap),
      maxMaxBufferLength: this.cap,
    });
    this.hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      if (!this.dead) this.video.playbackRate = this.deps.rate();
    });
    this.hls.on(Hls.Events.LEVEL_LOADED, (_event, data) =>
      this.onLevel(data.details),
    );
    this.hls.on(Hls.Events.FRAG_BUFFERED, () => {
      this.delay = NET_FIRST_MS;
    });
    this.hls.on(Hls.Events.ERROR, (_event, data) => this.onError(data));
    this.hls.attachMedia(video);
    this.hls.loadSource(this.auth);
    video.playbackRate = rate;
  }

  setRate(rate: number): void {
    if (this.dead) return;
    this.hls.config.maxBufferLength = Math.min(30 * rate, this.cap);
    this.video.playbackRate = rate;
  }

  // Idempotent: ends loads, timers and the media attachment.
  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
    this.hls.destroy();
  }

  private onLevel(details: LevelDetails): void {
    if (this.dead || this.parsed) return;
    this.parsed = true;
    const total = details.totalduration;
    this.deps.onParsed(total);
    let start = Math.max(0, Math.min(this.deps.startPos(), total - 1));
    // Under 1.4 s of the piece left, start in the next fragment if its wall time is near the wanted one.
    const frags = details.fragments;
    const j = frags.findIndex((x) => start < x.start + x.duration);
    const cur = frags[j];
    const next = frags[j + 1];
    if (
      j >= 0 &&
      cur &&
      next &&
      cur.start + cur.duration - start < 1.4 &&
      Math.abs(this.deps.wallAt(next.start + 0.05) - this.deps.wanted()) <= 1.45
    )
      start = next.start + 0.05;
    this.hls.startLoad(start);
    this.video.currentTime = start;
    this.video.playbackRate = this.deps.rate();
    this.deps.onReady();
  }

  private onError(data: ErrorData): void {
    if (this.dead) return;
    const code = data.response?.code;
    if (code === 401 || code === 403) {
      const since = Date.now() - this.signedAt;
      if (since >= RESIGN_MS) void this.resign();
      else if (data.fatal && this.retry === null)
        this.retry = setTimeout(() => {
          this.retry = null;
          void this.resign();
        }, RESIGN_MS - since);
      return;
    }
    if (
      data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR ||
      data.details === Hls.ErrorDetails.BUFFER_NUDGE_ON_STALL
    ) {
      if (data.fatal) this.hls.startLoad(this.video.currentTime);
      return;
    }
    if (!data.fatal) return;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      this.networkRetry();
      return;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !this.recovered) {
      this.recovered = true;
      const paused = this.video.paused;
      this.hls.recoverMediaError();
      this.video.playbackRate = this.deps.rate();
      if (!paused) void this.video.play().catch(() => undefined);
      return;
    }
    this.destroy();
    this.deps.onDead();
  }

  private async resign(): Promise<void> {
    if (this.dead) return;
    this.signedAt = Date.now();
    let next: string;
    try {
      next = await this.deps.sign(this.deps.path);
    } catch {
      this.networkRetry();
      return;
    }
    if (this.dead) return;
    this.auth = next;
    this.parsed = false;
    this.loadAgain();
  }

  // Reloads the manifest, or restarts the fragment load when the manifest is known.
  private loadAgain(): void {
    if (this.dead) return;
    if (this.parsed) this.hls.startLoad(this.video.currentTime);
    else this.hls.loadSource(this.auth);
  }

  // Backoff of 1 s doubling to 15 s; the first fragment buffered resets it.
  private networkRetry(): void {
    if (this.dead || this.retry !== null) return;
    const wait = this.delay;
    this.delay = Math.min(this.delay * 2, NET_MAX_MS);
    this.retry = setTimeout(() => {
      this.retry = null;
      this.loadAgain();
    }, wait);
  }
}
