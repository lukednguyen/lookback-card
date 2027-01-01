import { VideoRTC } from "../vendor/go2rtc/video-rtc.js";
import type { EngineEvent, EngineStats, LiveEngine, Quality } from "./engine";
import { FrameMonitor, playSafely } from "./frames";
import { isSafari, Pace } from "./pace";

const ELEMENT = "lbc-go2rtc-stream";

// Subclass of the unmodified go2rtc player. Its own connect, reconnect and visibility
// logic is turned off here; the engine and the controller decide when to connect.
class Go2rtcStream extends VideoRTC {
  gate = false;
  report: ((reason: "socket" | "refused") => void) | null = null;

  override connectedCallback(): void {}

  override disconnectedCallback(): void {}

  override onconnect(): boolean | undefined {
    if (!this.gate) {
      this.report?.("socket");
      return false;
    }
    this.gate = false;
    const started = super.onconnect();
    if (started === false) this.report?.("socket");
    return started;
  }

  override onclose(): void {
    this.ondisconnect();
    this.report?.("socket");
  }

  // The vendored code asks for play as soon as the stream opens; the pace hold owns that start.
  playHeld = false;

  override play(): void {
    const video = this.video;
    if (!video || this.playHeld) return;
    void playSafely(video).then((ok) => {
      if (!ok) this.report?.("refused");
    });
  }
}

if (!customElements.get(ELEMENT)) customElements.define(ELEMENT, Go2rtcStream);

// Refuses the vendored player's own playbackRate and lag seeks; the pace clock owns both. Gap jumps
// over timestamp gaps (writes equal to a buffered range start) still pass. `allow` opens the gate.
function guardLive(video: HTMLVideoElement): {
  allow(fn: () => void): void;
  release(): void;
} {
  const rate = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    "playbackRate",
  );
  const time = Object.getOwnPropertyDescriptor(
    HTMLMediaElement.prototype,
    "currentTime",
  );
  if (!rate?.get || !rate.set || !time?.get || !time.set)
    return { allow: (fn) => fn(), release: () => {} };
  let open = false;
  const starts = (v: HTMLVideoElement): number[] => {
    const b = v.buffered;
    return Array.from({ length: b.length }, (_, i) => b.start(i));
  };
  Object.defineProperty(video, "playbackRate", {
    configurable: true,
    get(this: HTMLVideoElement) {
      return (rate.get as () => number).call(this);
    },
    set(this: HTMLVideoElement, x: number) {
      if (open) (rate.set as (x: number) => void).call(this, x);
    },
  });
  Object.defineProperty(video, "currentTime", {
    configurable: true,
    get(this: HTMLVideoElement) {
      return (time.get as () => number).call(this);
    },
    set(this: HTMLVideoElement, x: number) {
      if (open || starts(this).some((s) => Math.abs(s - x) < 0.01))
        (time.set as (x: number) => void).call(this, x);
    },
  });
  return {
    allow(fn) {
      open = true;
      try {
        fn();
      } finally {
        open = false;
      }
    },
    release() {
      delete (video as { playbackRate?: number }).playbackRate;
      delete (video as { currentTime?: number }).currentTime;
    },
  };
}

// MSE only. The go2rtc player keeps its own buffer, and the lag is measured from it.
export class Go2rtcEngine implements LiveEngine {
  readonly video: HTMLVideoElement;
  private readonly el: Go2rtcStream;
  private readonly listeners = new Set<(e: EngineEvent) => void>();
  private generation = 0;
  private monitor: FrameMonitor | null = null;
  private bytes = 0;
  private sub = false;
  private pace: Pace | null = null;
  private guard: ReturnType<typeof guardLive> | null = null;
  private paceTimer: ReturnType<typeof setInterval> | null = null;

  setQuality(q: Quality): void {
    this.sub = q === "sd";
  }

  constructor(video: HTMLVideoElement, host: ParentNode) {
    this.video = video;
    this.el = new Go2rtcStream();
    this.el.video = video;
    this.el.mode = "mse";
    this.el.media = "video,audio";
    this.el.report = (reason) => this.emit({ type: "error", reason });
    this.el.hidden = true;
    host.append(this.el);
  }

  connect(url: () => Promise<string>): void {
    const gen = ++this.generation;
    if (!this.supported()) {
      this.emit({ type: "error", reason: "unsupported" });
      return;
    }
    void this.open(url, gen);
  }

  async stats(): Promise<EngineStats> {
    return { bytes: this.bytes };
  }

  bufferBehind(): number | null {
    return this.monitor?.bufferBehind() ?? null;
  }

  debugStats(): {
    floor: number | null;
    ahead: number | null;
    lag: number;
    target: number | null;
    rate: number;
  } | null {
    const m = this.monitor?.debugStats();
    if (!m) return null;
    return {
      ...m,
      target: this.pace?.target ?? null,
      rate: this.video.playbackRate,
    };
  }

  holding(): boolean {
    return this.el.playHeld;
  }

  stop(): void {
    this.generation++;
    this.stopPace();
    this.listeners.clear();
    this.el.gate = false;
    this.monitor?.stop();
    this.monitor = null;
    this.el.ondisconnect();
    this.el.remove();
  }

  on(listener: (e: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private startPace(): void {
    this.stopPace();
    this.pace = new Pace(this.sub, Date.now(), isSafari(navigator.userAgent));
    this.el.playHeld = true;
    // A reused video keeps its last rate, and the guard blocks the player's own reset.
    this.video.playbackRate = 1;
    this.guard = guardLive(this.video);
    this.paceTimer = setInterval(() => this.paceTick(), 250);
  }

  private stopPace(): void {
    if (this.paceTimer !== null) clearInterval(this.paceTimer);
    this.paceTimer = null;
    this.guard?.release();
    this.guard = null;
    this.pace = null;
  }

  // Applies one step of the pace clock: hold and play, catch-up seek or rate, buffer reconnect.
  private paceTick(): void {
    const pace = this.pace;
    const guard = this.guard;
    const v = this.video;
    if (!pace || !guard) return;
    const b = v.buffered;
    const end = b.length > 0 ? b.end(b.length - 1) : null;
    const step = pace.tick(Date.now(), {
      end,
      currentTime: v.currentTime,
      rate: v.playbackRate,
    });
    if (step.hold && !v.paused) v.pause();
    // Play is asked once per hold end (pace.ts). A user pause stops the engine (controller.ts pause),
    // and a refused play is reported by playSafely, so nothing here retries it.
    this.el.playHeld = step.hold;
    if (step.play && v.paused) {
      this.el.playHeld = false;
      this.el.play();
    }
    if (step.catchUp && end !== null) {
      const at = end - step.target;
      if (step.catchUp.seek) guard.allow(() => (v.currentTime = at));
      const rate = step.catchUp.rate;
      if (rate !== undefined && v.playbackRate !== rate)
        guard.allow(() => (v.playbackRate = rate));
    }
    if (step.reconnect) this.emit({ type: "buffer" });
  }

  private emit(e: EngineEvent): void {
    for (const l of [...this.listeners]) l(e);
  }

  private supported(): boolean {
    return "MediaSource" in window || "ManagedMediaSource" in window;
  }

  private async open(url: () => Promise<string>, gen: number): Promise<void> {
    let target: string;
    try {
      target = await url();
    } catch {
      if (gen === this.generation)
        this.emit({ type: "error", reason: "socket" });
      return;
    }
    if (gen !== this.generation) return;
    this.monitor = new FrameMonitor(
      this.video,
      (e) => {
        if (e.type === "stall") this.pace?.stall(Date.now());
        this.emit(e);
      },
      true,
    );
    this.monitor.start();
    this.startPace();
    this.el.gate = true;
    this.el.src = target;
    this.el.ws?.addEventListener("message", (ev) => {
      if (ev.data instanceof ArrayBuffer) this.bytes += ev.data.byteLength;
    });
  }
}
