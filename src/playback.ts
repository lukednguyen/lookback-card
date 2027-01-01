import type { Camera } from "./config";
import type { HomeAssistant } from "./ha";
import { LiveClock } from "./live-clock";
import {
  clampTime,
  dayStart,
  hourStart,
  type Piece,
} from "./recordings/pieces";
import { RecordingPlayer } from "./recordings/player";
import { RecordingStore } from "./recordings/store";
import { vi } from "./strings";

const TICK_MS = 250;
const FETCH_PAD_S = 900;
// Times this close to now are live.
const LIVE_EDGE_S = 25;
const REC_SKIP_S = 10;
const LIVE_SKIP_S = 30;
const RATES = [1, 2, 4, 8];
// Summary retries: after 5 s, then 15 s, then every 60 s while visible.
const SUMMARY_RETRY_MS = [5000, 15000];
const SUMMARY_EVERY_MS = 60000;
const REFRESH_AFTER_HIDDEN_MS = 10 * 60 * 1000;

export interface PlaybackHost {
  video(): HTMLVideoElement;
  hass(): HomeAssistant | undefined;
  startLive(): void;
  stopLive(): void;
  // State changed: the card re-renders.
  changed(): void;
  // Only the clock moved: the timeline and the time label update.
  clock(): void;
  flash(text: string): void;
  // Seconds buffered behind the live picture, or null; and whether live is paused.
  liveBehind(): number | null;
  livePaused(): boolean;
}

// Switches one camera between live and recordings. Owns the recording store, the player and the tick.
export class Playback {
  mode: "live" | "rec" = "live";
  private readonly host: PlaybackHost;
  private instanceId = "";
  private camera: Camera | null = null;
  private recStore: RecordingStore | null = null;
  private recPlayer: RecordingPlayer | null = null;
  private summaryOk = false;
  private summaryTries = 0;
  private summaryTimer: ReturnType<typeof setTimeout> | null = null;
  private summaryDay = 0;
  private hiddenAt = 0;
  private liveTime = 0;
  // In live, the time a drag over the timeline aims at; null when not dragging.
  private aim: number | null = null;
  private readonly liveClock = new LiveClock();
  private recTime = 0;
  private scrubbing = false;
  private visible = false;
  private pausedAtHide = false;
  private rateIndex = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(host: PlaybackHost) {
    this.host = host;
  }

  // The time the label and the timeline show: in live, the aimed time of a drag.
  get time(): number {
    return this.mode === "live" ? (this.aim ?? this.liveTime) : this.recTime;
  }

  // The playing time: the live time in live, whatever a drag aims at.
  get playTime(): number {
    return this.mode === "live" ? this.liveTime : this.recTime;
  }

  get aiming(): boolean {
    return this.aim !== null;
  }

  get dragging(): boolean {
    return this.scrubbing;
  }

  get store(): RecordingStore | null {
    return this.recStore;
  }

  get player(): RecordingPlayer | null {
    return this.recPlayer;
  }

  get rate(): number {
    return RATES[this.rateIndex] ?? 1;
  }

  // Seconds per back or forward press; live has only back.
  get skipSeconds(): number {
    return this.mode === "live" ? LIVE_SKIP_S : REC_SKIP_S;
  }

  // Returns true when the camera changed; the caller then restarts live.
  setCamera(instanceId: string, camera: Camera): boolean {
    const same =
      this.camera?.camera === camera.camera && this.instanceId === instanceId;
    this.instanceId = instanceId;
    this.camera = camera;
    if (same) return false;
    this.aim = null;
    this.stopPlayer();
    this.liveClock.reset();
    this.mode = "live";
    this.scrubbing = false;
    this.recStore = new RecordingStore(
      () => this.host.hass(),
      instanceId,
      camera.camera,
      () => this.host.changed(),
    );
    this.summaryOk = false;
    this.summaryTries = 0;
    this.summaryDay = 0;
    this.clearSummaryTimer();
    return true;
  }

  // A drag or coast ended without a seek: a live aim goes back to the live time.
  scrubEnd(): void {
    this.scrubbing = false;
    this.endAim();
  }

  scrubStart(): void {
    this.scrubbing = true;
    if (this.mode === "live" && this.aim === null) {
      this.aim = this.liveTime;
      this.host.changed();
    }
  }

  // While dragging, the recording only seeks inside what is loaded. In live the picture keeps playing.
  scrub(at: number): void {
    this.scrubbing = true;
    if (this.mode === "live") {
      const first = this.aim === null;
      this.aim = at;
      this.recStore?.ensure(at - FETCH_PAD_S, at + FETCH_PAD_S);
      if (first) this.host.changed();
      else this.host.clock();
      return;
    }
    this.recTime = at;
    this.recPlayer?.peek(at);
    this.host.clock();
  }

  seek(at: number, autoplay = true): void {
    this.scrubbing = false;
    const cam = this.camera;
    const store = this.recStore;
    if (!cam || !store) {
      this.endAim();
      return;
    }
    const now = Date.now() / 1000;
    const t = clampTime(at, store.min, now);
    if (t > now - LIVE_EDGE_S) {
      this.goLive();
      return;
    }
    if (this.mode === "live") {
      this.host.stopLive();
      this.mode = "rec";
    }
    this.recTime = t;
    if (this.recPlayer) void this.recPlayer.load(t, autoplay);
    else this.openPlayer(t, autoplay);
    // After recTime is set: the label never shows the live time between the two.
    this.aim = null;
    this.host.changed();
  }

  // Back and forward by one skip; live goes back into a recording 30 s old.
  skip(dir: -1 | 1): void {
    if (this.mode === "live") {
      if (dir < 0)
        this.seek((this.liveTime || Date.now() / 1000) - LIVE_SKIP_S);
      return;
    }
    this.seek(this.recTime + dir * REC_SKIP_S);
  }

  // Keeps the time of day when that hour has footage on the picked day (B:196); otherwise
  // the nearest recorded hour of the day. A day with no footage changes nothing.
  pickDay(day: number): void {
    const store = this.recStore;
    if (!store) return;
    const now = Date.now() / 1000;
    const t = this.time;
    const want = clampTime(day + (t - dayStart(t)), store.min, now);
    const hours = store.hours;
    const recorded = (h: number): boolean => {
      const p: Piece[] | null | undefined = hours.get(h);
      return p === null || (p !== undefined && p.length > 0);
    };
    if (recorded(hourStart(want)) && dayStart(want) === day) {
      this.seek(want);
      return;
    }
    let best: number | null = null;
    for (const h of hours.keys()) {
      if (dayStart(h) !== day || !recorded(h)) continue;
      const hour = hourStart(want);
      if (best === null || Math.abs(h - hour) < Math.abs(best - hour)) best = h;
    }
    if (best === null) return;
    const first = hours.get(best)?.[0]?.[0];
    this.seek(Math.max(best, first ?? best));
  }

  goLive(): void {
    if (this.mode === "live") {
      this.endAim();
      return;
    }
    this.stopPlayer();
    this.liveClock.reset();
    this.mode = "live";
    this.scrubbing = false;
    this.aim = null;
    this.host.startLive();
    this.host.changed();
  }

  togglePlay(): void {
    const p = this.recPlayer;
    if (!p) return;
    if (p.paused) p.play();
    else p.pause();
    this.host.changed();
  }

  retry(): void {
    this.recPlayer?.retry();
  }

  cycleRate(): void {
    this.rateIndex = (this.rateIndex + 1) % RATES.length;
    this.recPlayer?.setRate(this.rate);
    this.host.changed();
  }

  show(): void {
    if (this.visible) return;
    this.visible = true;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
    if (!this.summaryOk) this.askSummary();
    else if (Date.now() - this.hiddenAt > REFRESH_AFTER_HIDDEN_MS)
      this.askSummary(true);
    if (this.mode === "rec" && this.recPlayer === null)
      this.openPlayer(this.recTime, !this.pausedAtHide);
  }

  // Remembers the time and pause state of a recording; the player is destroyed.
  hide(): void {
    this.aim = null;
    this.scrubbing = false;
    if (!this.visible) return;
    this.visible = false;
    this.hiddenAt = Date.now();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.clearSummaryTimer();
    if (this.recPlayer) {
      this.pausedAtHide = this.recPlayer.paused;
      this.recTime = this.recPlayer.time();
      this.stopPlayer();
    }
  }

  // Ends a live drag: the label and the live dot go back to live.
  private endAim(): void {
    if (this.aim === null) return;
    this.aim = null;
    this.host.changed();
  }

  // Seconds the recorded band lags the wall clock: the camera's delay in live, its recording delay in rec.
  bandDelay(): number {
    const cam = this.camera;
    if (!cam) return 0;
    return this.mode === "live" ? cam.delay : cam.recDelay;
  }

  private tick(): void {
    const cam = this.camera;
    if (!cam) return;
    const now = Date.now() / 1000;
    if (!this.summaryOk && this.summaryTimer === null) this.askSummary();
    if (this.summaryOk && dayStart(now) !== this.summaryDay)
      this.askSummary(true);
    if (this.mode === "live") {
      this.liveTime = this.liveClock.tick(
        now,
        cam.delay,
        this.host.liveBehind(),
        this.host.livePaused(),
      );
    } else if (!this.scrubbing && this.recPlayer) {
      this.recPlayer.watch(performance.now());
      // Paused, the video's time does not move, so this does not drift either.
      this.recTime = this.recPlayer.time();
    }
    const t = this.time;
    this.recStore?.ensure(t - FETCH_PAD_S, t + FETCH_PAD_S);
    this.host.clock();
  }

  // Loads the day summary. Failures retry on a delay; refreshes do not retry.
  private askSummary(refresh = false): void {
    const store = this.recStore;
    if (!store || !this.host.hass()) return;
    this.summaryDay = dayStart(Date.now() / 1000);
    const job = refresh ? store.refresh() : store.load();
    job.then(
      () => {
        if (this.recStore !== store) return;
        this.summaryOk = true;
        this.summaryTries = 0;
      },
      () => {
        if (this.recStore !== store || refresh) return;
        if (this.summaryTries === 0) this.host.flash(vi.recordingsFailed);
        this.retrySummary(store);
      },
    );
  }

  private retrySummary(store: RecordingStore): void {
    const delay = SUMMARY_RETRY_MS[this.summaryTries] ?? SUMMARY_EVERY_MS;
    this.summaryTries += 1;
    this.summaryTimer = setTimeout(() => {
      this.summaryTimer = null;
      if (this.visible && this.recStore === store) this.askSummary();
    }, delay);
  }

  private clearSummaryTimer(): void {
    if (this.summaryTimer !== null) clearTimeout(this.summaryTimer);
    this.summaryTimer = null;
  }

  private openPlayer(at: number, autoplay: boolean): void {
    const cam = this.camera;
    const store = this.recStore;
    if (!cam || !store) return;
    const player = new RecordingPlayer(this.host.video(), {
      store,
      instanceId: this.instanceId,
      camera: cam.camera,
      recDelay: cam.recDelay,
      onChange: () => this.host.changed(),
    });
    player.setRate(this.rate);
    this.recPlayer = player;
    void player.load(at, autoplay);
  }

  private stopPlayer(): void {
    this.recPlayer?.stop();
    this.recPlayer = null;
  }
}
