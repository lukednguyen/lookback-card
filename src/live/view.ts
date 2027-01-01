import type { Camera, Settings } from "../config";
import { type HomeAssistant, liveUrl, StreamPath, stillUrl } from "../ha";
import {
  readAutoQuality,
  readQualityMode,
  writeAutoQuality,
  writeQualityMode,
} from "../storage";
import { vi as t } from "../strings";
import type { NativeVideo } from "../ui/fullscreen";
import {
  type ControllerDeps,
  LiveController,
  type Mode,
  type Note,
} from "./controller";
import type { EngineEvent, LiveEngine, Quality, Slot } from "./engine";
import { playSafely } from "./frames";
import { Go2rtcEngine } from "./go2rtc";
import { StillRefresher } from "./stills";

export interface LiveHost {
  hass(): HomeAssistant | undefined;
  settings(): Settings | null;
  camera(): Camera | undefined;
  // Where the engines find their video elements.
  root(): ParentNode;
  nativeFullscreen(): boolean;
  // Idle timer starts with each live start.
  idleStart(): void;
  thumbsStart(): void;
  changed(): void;
  hint(text: string): void;
  flash(text: string): void;
}

// The live picture: two slots, the still layer, the controller and the live settings.
export class LiveView {
  muted = true;
  quality: Quality = "hd";
  noSub = false;
  qualityMode: Mode = readQualityMode();
  waiting = false;
  paused = false;
  behind = false;
  stillsOn = false;
  pictured = false;
  // Slots whose engine has presented a frame. The shown slot's entry hides the loading spinner.
  private presentedSlots = new Set<Slot>();
  // Page state: true from hide() until show(), also across a camera change.
  private hiddenNow = false;
  private engines: (LiveEngine | null)[] = [null, null];
  private slots: [HTMLVideoElement, HTMLVideoElement] | null = null;
  private stillEl: HTMLImageElement | null = null;
  private visible: Slot = 0;
  private controller: LiveController | null = null;
  private readonly streamPath = new StreamPath();
  private readonly stills: StillRefresher;
  private readonly host: LiveHost;

  constructor(host: LiveHost) {
    this.host = host;
    this.stills = new StillRefresher(
      () => this.stillEl,
      () => this.stillSource(),
    );
  }

  get running(): boolean {
    return this.controller !== null;
  }

  attach(
    slots: [HTMLVideoElement, HTMLVideoElement],
    still: HTMLImageElement | null,
  ): void {
    this.slots = slots;
    this.stillEl = still;
  }

  // The slot on screen in live.
  visibleVideo(): HTMLVideoElement {
    return this.slotVideo(this.visible);
  }

  // Restarts live on the same two videos, dropping the old picture first.
  restart(): void {
    this.stop();
    this.clearPicture();
    // A failing still on the old camera must not delay the new camera's still.
    this.stills.clearRetry();
    this.start();
  }

  get presented(): boolean {
    return this.pictured || this.presentedSlots.has(this.visible);
  }

  start(): void {
    if (!this.slots) return;
    this.pictured = false;
    this.presentedSlots.clear();
    this.host.idleStart();
    if (!this.hiddenNow) this.showStill(true);
    const deps: ControllerDeps = {
      createEngine: (slot) => this.makeEngine(slot),
      urlFor: (quality) => this.urlFor(quality),
      showSlot: (slot) => this.showSlot(slot),
      showStill: (on) => {
        this.stillsOn = on;
        this.showStill(on);
        if (on) this.host.hint(t.slowStills);
      },
      onNote: (note) => this.onNote(note),
      onQuality: (current, noSub) => this.onQuality(current, noSub),
      onSwitchFailed: (quality) => this.onSwitchFailed(quality),
      onAutoQuality: (quality) => writeAutoQuality(quality),
    };
    const controller = new LiveController(deps);
    this.controller = controller;
    if (this.host.nativeFullscreen()) controller.setPinned(true);
    // The picked quality carries over to the next camera.
    controller.setMode(this.qualityMode);
    controller.start(this.qualityMode === "auto" ? readAutoQuality() : null);
    if (this.hiddenNow) controller.hide();
    this.host.thumbsStart();
  }

  stop(): void {
    this.controller?.stop();
    this.controller = null;
    this.waiting = false;
    this.paused = false;
    this.behind = false;
    this.host.changed();
    this.showStill(false);
  }

  // Live stops for a recording: no live picture stays on screen behind it.
  stopForRecording(): void {
    this.stop();
    this.clearPicture();
  }

  // The last frame stays in the still layer while hidden; no still refresh runs.
  hide(): void {
    if (this.hiddenNow) return;
    this.hiddenNow = true;
    this.stills.hide();
    if (!this.controller) return;
    // Paused, waiting and slow stills keep their own picture and state.
    if (!this.paused && !this.waiting && !this.stillsOn) {
      this.freezeFrame();
      this.pictured = false;
      this.presentedSlots.clear();
    }
    this.controller.hide();
    this.host.changed();
  }

  show(): void {
    if (!this.hiddenNow) return;
    this.hiddenNow = false;
    if (!this.controller) return;
    this.controller.show();
    if (!this.paused && !this.waiting) this.showStill(true);
    this.host.changed();
  }

  setPinned(on: boolean): void {
    this.controller?.setPinned(on);
  }

  bufferBehind(): number | null {
    if (this.stillsOn || this.paused) return null;
    return this.controller?.bufferBehind() ?? null;
  }

  debugStats(): {
    floor: number | null;
    ahead: number | null;
    lag: number;
    target: number | null;
    rate: number;
  } | null {
    if (this.stillsOn) return null;
    return this.controller?.debugStats() ?? null;
  }

  // Runs on a tap on the card. A paused card stays paused: only its play button resumes it.
  tap(): void {
    if (!this.paused)
      for (const v of this.slots ?? []) void v.play().catch(() => undefined);
    this.controller?.tap();
  }

  togglePlay(): void {
    if (!this.controller) return;
    if (this.paused) this.controller.resume();
    else if (!this.waiting) this.pause();
  }

  liveTap(): void {
    if (!this.controller) return;
    if (this.paused) this.controller.resume();
    else if (this.stillsOn || this.behind) this.controller.refresh();
  }

  setQualityMode(mode: Mode): void {
    this.qualityMode = mode;
    writeQualityMode(this.qualityMode);
    this.controller?.setMode(this.qualityMode);
    this.host.changed();
  }

  toggleSound(active: HTMLVideoElement): void {
    this.muted = !this.muted;
    active.muted = this.muted;
    this.host.changed();
  }

  // Keeps the card's sound state equal to the visible video. A mute the browser forces
  // (refused autoplay) is shown to the user.
  onVolumeChange(v: HTMLVideoElement, active: HTMLVideoElement): void {
    if (v !== active) return;
    if (v.muted === this.muted) return;
    this.muted = v.muted;
    if (v.muted) this.host.flash(t.muted);
    this.host.changed();
  }

  onStillLoad(): void {
    if (!this.stills.running) return;
    this.host.hint(this.stillsOn ? t.slowStills : "");
  }

  onStillError(): void {
    if (!this.stills.running) return;
    this.stills.failed();
    this.host.hint(t.offline);
  }

  // Freezes the picture in the still layer, then stops the engines.
  private pause(): void {
    this.freezeFrame();
    this.stills.hide();
    this.host.hint("");
    this.controller?.pause();
  }

  // Keeps the picture on screen when no frame can be drawn.
  private freezeFrame(): void {
    const v = this.slotVideo(this.visible);
    if (
      !this.stillEl ||
      this.stillsOn ||
      v.readyState < 2 ||
      v.videoWidth === 0
    )
      return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0);
    this.stillEl.src = canvas.toDataURL("image/jpeg", 0.92);
    this.stillEl.hidden = false;
  }

  private clearPicture(): void {
    for (const v of this.slots ?? []) v.classList.remove("shown");
    this.stillEl?.removeAttribute("src");
  }

  private onQuality(current: Quality, noSub: boolean): void {
    this.quality = current;
    this.noSub = noSub;
    this.host.changed();
  }

  private onSwitchFailed(quality: Quality): void {
    this.host.flash(quality === "hd" ? t.hdSwitchFailed : t.sdSwitchFailed);
  }

  private onNote(note: Note): void {
    if (note === "tap-wait" || note === "tap-go")
      this.waiting = note === "tap-wait";
    else if (note === "paused" || note === "resumed")
      this.paused = note === "paused";
    else if (note === "behind" || note === "caught-up")
      this.behind = note === "behind";
    else return;
    this.host.changed();
  }

  private slotVideo(slot: Slot): HTMLVideoElement {
    const v = this.slots?.[slot];
    if (!v) throw new Error("lookback-card: video slot missing");
    return v;
  }

  private makeEngine(slot: Slot): LiveEngine {
    const video = this.slotVideo(slot);
    const engine = new Go2rtcEngine(video, this.host.root());
    this.engines[slot] = engine;
    let delivered = false;
    engine.on((e: EngineEvent) => {
      if (e.type === "presented") {
        this.presentedSlots.add(slot);
        this.host.changed();
      } else if (e.type === "firstframe") {
        delivered = true;
        this.streamPath.delivered();
        this.onPicture();
      } else if (e.type === "error" && e.reason === "socket" && !delivered) {
        this.streamPath.failed();
      }
    });
    return engine;
  }

  private onPicture(): void {
    this.pictured = true;
    this.showStill(false);
    this.host.changed();
  }

  private urlFor(quality: Quality): () => Promise<string> {
    return () => {
      const hass = this.host.hass();
      const settings = this.host.settings();
      const cam = this.host.camera();
      if (!hass || !settings || !cam)
        return Promise.reject(new Error("lookback-card: not ready"));
      const stream = quality === "sd" ? cam.sub : cam.camera;
      return liveUrl(
        hass,
        settings.instanceId,
        this.streamPath.current,
        stream,
      );
    };
  }

  private showSlot(slot: Slot): void {
    // A swap would leave iPhone video fullscreen on a stopped video, so it is left first.
    if (this.host.nativeFullscreen() && slot !== this.visible)
      (this.slotVideo(this.visible) as NativeVideo).webkitExitFullscreen?.();
    this.visible = slot;
    const shown = this.slotVideo(slot);
    shown.muted = this.muted;
    shown.classList.add("shown");
    const standby = this.slotVideo(slot === 0 ? 1 : 0);
    standby.classList.remove("shown");
    standby.muted = true;
    // A held start (pace.ts) waits for its own play.
    if (shown.paused && !this.engines[slot]?.holding?.())
      void playSafely(shown);
  }

  private showStill(on: boolean): void {
    if (!this.stillEl) return;
    if (!on) {
      this.stills.hide();
      this.stillEl.hidden = true;
      this.host.hint("");
      return;
    }
    this.stillEl.hidden = false;
    this.stills.show();
  }

  private stillSource(): string | null {
    const entity = this.host.camera()?.entity;
    const hass = this.host.hass();
    if (!hass || !entity) return null;
    return stillUrl(hass, entity);
  }
}
