import type { EngineEvent, LiveEngine, Quality, Slot } from "./engine";

export type Mode = "auto" | "hd" | "sd";

export type Note =
  | "rekick"
  | "stills"
  | "quality-hd"
  | "quality-sd"
  | "sd-no-data-hd"
  | "probe-start"
  | "probe-pass"
  | "probe-fail"
  | "hidden"
  | "shown"
  | "tap-wait"
  | "tap-go"
  | "paused"
  | "resumed"
  | "behind"
  | "caught-up";

export interface ControllerDeps {
  createEngine(slot: Slot): LiveEngine;
  urlFor(quality: Quality): () => Promise<string>;
  showSlot(slot: Slot): void;
  showStill(on: boolean): void;
  onNote?(note: Note): void;
  // Reports the quality on screen and whether the camera has no sub stream (SD gave no data twice).
  onQuality?(current: Quality, noSub: boolean): void;
  // A quality the user picked did not start; the picture on screen is kept.
  onSwitchFailed?(quality: Quality): void;
  // Auto's quality changed on a swap that drew a frame; not reported without a sub stream.
  onAutoQuality?(quality: Quality): void;
}

export interface ControllerSnapshot {
  running: boolean;
  hidden: boolean;
  mode: Mode;
  quality: Quality;
  stills: boolean;
  probing: boolean;
  hdBlockedUntil: number;
}

interface Run {
  engine: LiveEngine;
  slot: Slot;
  quality: Quality;
  probe: boolean;
  userSwitch: boolean;
  launchedAt: number;
  firstFrameAt: number | null;
  dead: boolean;
  unsub: () => void;
  bytes: number;
  bytesAt: number;
  lag: number | null;
  errorAt: number | null;
}

const SEC = 1000;
const MIN = 60 * SEC;
const TICK_MS = 500;
const BLOCK_MS = [1 * MIN, 2 * MIN, 5 * MIN];
const LAG_COOLDOWN_MS = [30 * SEC, 60 * SEC, 120 * SEC];
// The Trực tiếp pill turns grey above this lag (P:17).
const BEHIND_S = 3;

const at = (list: number[], index: number): number =>
  list[Math.min(index, list.length - 1)] ?? 0;

// Weak-network rules for one camera. Engines never reconnect by themselves;
// every reconnect or quality change goes through this class.
export class LiveController {
  private readonly deps: ControllerDeps;
  private mode: Mode = "auto";
  private quality: Quality = "hd";
  private running = false;
  private hidden = false;
  private paused = false;
  private pinned = false;
  private behind = false;
  private stills = false;
  private active: Run | null = null;
  private pending: Run | null = null;
  private visible: Slot = 0;
  private stallTimes: number[] = [];
  private lastStallAt = Number.NEGATIVE_INFINITY;
  private stallSince: number | null = null;
  private stallTriggers = 0;
  private progressSince: number | null = null;
  private startedAt = 0;
  private pictureSeen = false;
  private dataRekickUsed = false;
  private noPictureFellBack = false;
  private sdNoData = 0;
  private sdSince = 0;
  // Lag samples of the active HD run from the last 10 s, for the too-slow rule.
  private lagSamples: { at: number; lag: number }[] = [];
  private shortRun = 0;
  private lagWarmUntil = 0;
  // Set by picking Auto on SD: the probe skips the 30 s clean-SD wait until it starts.
  private probeNow = false;
  // Start of the current stretch on HD without a stall or lag over 2.5 s.
  private hdCleanSince = 0;
  private lagHighSince: number | null = null;
  private lagHighAt = 0;
  private lagLevel = 0;
  private lagCooldownUntil = 0;
  private hdBlockedUntil = 0;
  private probeFails = 0;
  private downFails = 0;
  private upgraded = false;
  private lastSwitchAt = Number.NEGATIVE_INFINITY;
  private stillsRetryAt = 0;
  private waitingTap = false;
  private tapAt: number | null = null;
  private noSub = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(deps: ControllerDeps) {
    this.deps = deps;
  }

  // autoQuality is where Auto starts; fixed HD and SD ignore it.
  start(autoQuality: Quality | null = null): void {
    if (this.running) return;
    this.running = true;
    this.hidden = false;
    const sd =
      this.mode === "sd" || (this.mode === "auto" && autoQuality === "sd");
    this.quality = sd ? "sd" : "hd";
    if (this.quality === "sd") this.sdSince = Date.now();
    this.visible = 0;
    this.beginSession();
    this.startTimer();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.hidden = false;
    this.paused = false;
    this.behind = false;
    this.clearWait();
    this.tapAt = null;
    this.stopTimer();
    this.stopRuns();
    this.setStills(false);
  }

  setMode(mode: Mode): void {
    const from = this.mode;
    this.mode = mode;
    if (!this.running) return;
    if (mode === "auto") {
      // Picking Auto again changes nothing. Otherwise it wishes for HD: a probe starts at once, no blind switch.
      if (from === "auto") return;
      this.hdBlockedUntil = 0;
      this.probeFails = 0;
      this.downFails = 0;
      this.probeNow = this.quality === "sd";
      if (this.quality === "hd" && this.pending?.quality === "sd")
        this.stopPending();
      return;
    }
    this.probeNow = false;
    if (this.hidden) {
      this.setQuality(mode);
      return;
    }
    // No engine while paused: the pick is kept for resume() and shown on the badge now.
    if (this.paused) {
      this.setQuality(mode);
      this.reportQuality();
      return;
    }
    if (this.pending?.probe) this.stopPending();
    if (this.stills) {
      this.setQuality(mode);
      this.reportQuality();
      return;
    }
    if (this.active && mode !== this.quality) this.switchTo(mode, true);
  }

  // Marks when the card starts to show SD; the HD probe waits 30 s clean from here.
  private setQuality(q: Quality): void {
    if (q === "sd" && this.quality !== "sd") this.sdSince = Date.now();
    this.quality = q;
  }

  hide(): void {
    if (!this.running || this.hidden) return;
    this.hidden = true;
    this.clearShortfall();
    this.stopTimer();
    this.stopRuns();
    this.deps.onNote?.("hidden");
  }

  show(): void {
    if (!this.running || !this.hidden) return;
    this.hidden = false;
    if (this.paused) return;
    this.startTimer();
    this.beginSession();
    this.deps.onNote?.("shown");
  }

  // The user paused: no engine, no timer, until resume(). The card draws the frame first.
  pause(): void {
    if (!this.running || this.paused) return;
    this.paused = true;
    this.clearShortfall();
    this.clearWait();
    this.tapAt = null;
    this.stopTimer();
    this.stopRuns();
    this.deps.onNote?.("paused");
  }

  // iPhone native video fullscreen is on: a reconnect that swaps the video would leave it.
  setPinned(on: boolean): void {
    this.pinned = on;
  }

  // Connects again at live, on the visible slot.
  resume(): void {
    if (!this.running || !this.paused) return;
    this.paused = false;
    this.deps.onNote?.("resumed");
    if (this.hidden) return;
    this.startTimer();
    this.beginSession();
  }

  // Reconnects from the Trực tiếp pill. A still stays up until the new connection draws a frame.
  refresh(): void {
    if (!this.running || this.hidden || this.paused) return;
    this.stills = false;
    this.beginSession();
  }

  // Seconds buffered behind the picture of the active run; null without a run or on stills.
  bufferBehind(): number | null {
    if (this.stills) return null;
    return this.active?.engine.bufferBehind?.() ?? null;
  }

  debugStats(): {
    floor: number | null;
    ahead: number | null;
    lag: number;
    target: number | null;
    rate: number;
  } | null {
    if (this.stills) return null;
    return this.active?.engine.debugStats?.() ?? null;
  }

  snapshot(): ControllerSnapshot {
    return {
      running: this.running,
      hidden: this.hidden,
      mode: this.mode,
      quality: this.quality,
      stills: this.stills,
      probing: this.pending?.probe === true,
      hdBlockedUntil: this.hdBlockedUntil,
    };
  }

  // Called on the card's tap, after the card has played both videos inside the gesture.
  // Time spent waiting does not count: the rules start again from the tap.
  tap(): void {
    if (!this.waitingTap) return;
    this.waitingTap = false;
    const n = Date.now();
    this.tapAt = n;
    this.startedAt = n;
    this.progressSince = n;
    this.stallSince = null;
    this.lagHighSince = null;
    if (this.active) {
      this.active.bytesAt = n;
      // A socket or media error that came during the wait: reconnect now, not after the picture timeout.
      if (this.active.errorAt !== null) {
        this.active.errorAt = null;
        this.rekick();
      }
    }
    this.deps.onNote?.("tap-go");
  }

  private waitTap(): void {
    this.waitingTap = true;
    this.clearShortfall();
    this.tapAt = null;
    this.stallSince = null;
    this.lagHighSince = null;
    this.deps.onNote?.("tap-wait");
  }

  // Ends the wait and tells the card, so the play button goes away with it.
  private clearWait(): void {
    if (!this.waitingTap) return;
    this.waitingTap = false;
    this.deps.onNote?.("tap-go");
  }

  private beginSession(): void {
    this.stopRuns();
    this.clearShortfall();
    this.setStills(false);
    this.clearWait();
    this.tapAt = null;
    const n = Date.now();
    this.startedAt = n;
    this.pictureSeen = false;
    this.dataRekickUsed = false;
    this.noPictureFellBack = false;
    this.stallTimes = [];
    this.stallSince = null;
    this.progressSince = n;
    this.lagHighSince = null;
    this.hdCleanSince = n;
    this.active = this.launch(this.quality, this.visible, false);
    this.deps.showSlot(this.visible);
    this.reportQuality();
  }

  private reportQuality(): void {
    this.deps.onQuality?.(this.quality, this.noSub);
  }

  private launch(
    quality: Quality,
    slot: Slot,
    probe: boolean,
    userSwitch = false,
  ): Run {
    const engine = this.deps.createEngine(slot);
    const n = Date.now();
    const run: Run = {
      engine,
      slot,
      quality,
      probe,
      userSwitch,
      launchedAt: n,
      firstFrameAt: null,
      dead: false,
      unsub: () => undefined,
      bytes: 0,
      bytesAt: n,
      lag: null,
      errorAt: null,
    };
    run.unsub = engine.on((e) => this.onEvent(run, e));
    engine.setQuality?.(quality);
    engine.connect(this.deps.urlFor(quality));
    return run;
  }

  private stopRun(run: Run | null): void {
    if (!run || run.dead) return;
    run.dead = true;
    run.unsub();
    run.engine.stop();
  }

  private stopPending(): void {
    this.stopRun(this.pending);
    this.pending = null;
  }

  private stopRuns(): void {
    this.stopPending();
    this.stopRun(this.active);
    this.active = null;
  }

  private hiddenSlot(): Slot {
    return this.visible === 0 ? 1 : 0;
  }

  private setStills(on: boolean): void {
    if (this.stills === on) return;
    this.stills = on;
    this.deps.showStill(on);
  }

  private onEvent(run: Run, e: EngineEvent): void {
    if (run.dead) return;
    const n = Date.now();
    if (run === this.pending) {
      this.onPendingEvent(run, e);
      return;
    }
    if (run !== this.active) return;
    // While waiting for a tap, only pictures and errors count.
    if (this.waitingTap && e.type !== "firstframe" && e.type !== "error")
      return;
    switch (e.type) {
      case "firstframe":
        this.pictureSeen = true;
        this.lagWarmUntil = n + 3 * SEC;
        this.clearShortfall();
        this.sdNoData = 0;
        this.progressSince = n;
        break;
      case "stall":
        // A stall of the SD picture during a probe: HD would take the bandwidth SD needs.
        if (this.pending?.probe) this.failProbe();
        this.hdCleanSince = n;
        this.onStall(n);
        break;
      case "resume":
        this.stallSince = null;
        this.progressSince = n;
        break;
      case "buffer":
        this.rekick();
        break;
      case "lag":
        run.lag = e.seconds;
        this.checkShortfall(n, e.seconds, e.arriving === true);
        this.setBehind(e.seconds > BEHIND_S);
        if (e.seconds > 1.5 && this.pending?.probe) this.failProbe();
        if (e.seconds > 2.5) {
          this.hdCleanSince = n;
          this.lagHighSince ??= n;
          this.lagHighAt = n;
        } else {
          this.lagHighSince = null;
        }
        break;
      case "error":
        if (e.reason === "refused") this.waitTap();
        else if (e.reason === "socket" || e.reason === "media") run.errorAt = n;
        break;
    }
  }

  private setBehind(on: boolean): void {
    if (this.behind === on) return;
    this.behind = on;
    this.deps.onNote?.(on ? "behind" : "caught-up");
  }

  private onPendingEvent(run: Run, e: EngineEvent): void {
    switch (e.type) {
      case "firstframe":
        run.firstFrameAt = Date.now();
        if (!run.probe) this.swap(run);
        break;
      case "stall":
        if (run.probe) this.failProbe();
        break;
      case "lag":
        run.lag = e.seconds;
        break;
      case "error":
        if (e.reason === "refused") this.failPending(run);
        else if (e.reason === "socket" || e.reason === "media") {
          if (run.probe) this.failProbe();
          else if (run.userSwitch) this.failSwitch();
          else if (run.quality === "sd" && this.quality === "hd")
            this.stopPending();
          else run.errorAt = Date.now();
        }
        break;
      default:
        break;
    }
  }

  private onStall(n: number): void {
    this.lastStallAt = n;
    this.stallTimes = [...this.stallTimes.filter((t) => t > n - MIN), n];
    this.stallSince ??= n;
    this.progressSince = null;
    if (this.stallTimes.length >= 3) this.goSd();
  }

  private startTimer(): void {
    if (this.timer === null)
      this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    if (!this.running || this.hidden) return;
    const n = Date.now();
    if (this.stills) {
      if (n >= this.stillsRetryAt) this.beginSession();
      return;
    }
    // Waiting for a tap: no stall, frozen, no-picture or SD rules run.
    if (this.waitingTap) return;
    void this.pollStats();
    if (this.lagLevel > 0 && n - this.lagHighAt >= 5 * MIN) this.lagLevel = 0;
    if (this.quality === "hd" && n - this.hdCleanSince >= 5 * MIN) {
      this.probeFails = 0;
      this.downFails = 0;
    }
    if (
      this.stallTriggers > 0 &&
      this.progressSince !== null &&
      n - this.progressSince >= 30 * SEC
    ) {
      this.stallTriggers = 0;
    }
    if (this.checkPending(n)) return;
    this.checkActive(n);
  }

  // Returns true when it changed the run set, so the tick stops there.
  private checkPending(n: number): boolean {
    const p = this.pending;
    if (!p) return false;
    if (p.probe) {
      if (p.firstFrameAt === null && n - p.launchedAt >= 12 * SEC)
        this.failProbe();
      else if (
        p.firstFrameAt !== null &&
        n - p.firstFrameAt >= 10 * SEC &&
        this.probeClean(p)
      )
        this.passProbe();
      else if (n - p.launchedAt >= 25 * SEC) this.failProbe();
      else return false;
      return true;
    }
    if (p.errorAt !== null && n - p.errorAt >= 2 * SEC) {
      this.rekick();
      return true;
    }
    if (p.firstFrameAt === null && n - p.launchedAt >= 12 * SEC) {
      if (p.userSwitch) this.failSwitch();
      else this.stopPending();
      return true;
    }
    return false;
  }

  // Too slow for HD: the lag grew by 2 s over the last 10 s on two arriving samples in a row.
  private checkShortfall(n: number, lag: number, arriving: boolean): void {
    if (this.mode !== "auto" || this.quality !== "hd" || n < this.lagWarmUntil)
      return;
    this.lagSamples = this.lagSamples.filter((s) => s.at > n - 10 * SEC);
    this.lagSamples.push({ at: n, lag });
    const oldest = this.lagSamples[0]?.lag ?? lag;
    this.shortRun = arriving && lag - oldest >= 2 ? this.shortRun + 1 : 0;
    if (this.shortRun >= 2 && this.goSd()) this.clearShortfall();
  }

  private clearShortfall(): void {
    this.lagSamples = [];
    this.shortRun = 0;
  }

  private checkActive(n: number): void {
    const a = this.active;
    if (!a) return;
    // After a tap, a picture must follow within 10 s; otherwise reconnect once.
    if (this.tapAt !== null) {
      if (this.pictureSeen) this.tapAt = null;
      else if (n - this.tapAt >= 10 * SEC) {
        this.tapAt = null;
        this.rekick();
        return;
      } else return;
    }
    // The SD run started from HD gets its 12 s; HD rules wait for it.
    const sdWait = this.sdRunPending();
    // rule 2: socket or media error
    if (!sdWait && a.errorAt !== null && n - a.errorAt >= 2 * SEC) {
      a.errorAt = null;
      this.rekick();
      return;
    }
    // rule 3: no bytes for 5 s after connect, reconnect once per session
    if (!sdWait && !this.dataRekickUsed && n - a.bytesAt >= 5 * SEC) {
      this.dataRekickUsed = true;
      if (!(this.pictureSeen && this.goSd())) this.rekick();
      return;
    }
    // rule 3: no picture after 10 s
    if (!this.pictureSeen && n - this.startedAt >= 10 * SEC) {
      if (this.quality === "sd") {
        this.sdNoData++;
        if (this.sdNoData >= 2) {
          this.sdNoData = 0;
          this.quality = "hd";
          this.noSub = true;
          this.deps.onNote?.("sd-no-data-hd");
          this.beginSession();
          return;
        }
      }
      this.enterStills();
      return;
    }
    // rule 7: no picture in 6 s on HD
    if (
      !this.pictureSeen &&
      !this.noPictureFellBack &&
      n - this.startedAt >= 6 * SEC &&
      this.goSd()
    ) {
      this.noPictureFellBack = true;
      return;
    }
    // rule 4 in Auto on HD: a stall of 3 s tries SD once per stall
    if (
      !sdWait &&
      this.stallSince !== null &&
      n - this.stallSince >= 3 * SEC &&
      this.lastSwitchAt < this.stallSince &&
      this.goSd()
    )
      return;
    // rule 4: no new frame for 6 s, third time shows stills
    if (!sdWait && this.stallSince !== null && n - this.stallSince >= 6 * SEC) {
      this.stallSince = null;
      this.stallTriggers++;
      if (this.stallTriggers >= 3) this.enterStills();
      else this.rekick();
      return;
    }
    // rule 7: lag over 2.5 s for 5 s on HD
    if (
      this.lagHighSince !== null &&
      n - this.lagHighSince >= 5 * SEC &&
      this.goSd()
    )
      return;
    // rule 6: lag over 2.5 s for 6 s, reconnect with cooldown
    if (
      !sdWait &&
      this.lagHighSince !== null &&
      n - this.lagHighSince >= 6 * SEC &&
      n >= this.lagCooldownUntil &&
      !this.pinned
    ) {
      this.lagCooldownUntil = n + at(LAG_COOLDOWN_MS, this.lagLevel);
      this.lagLevel++;
      this.lagHighSince = null;
      this.rekick();
      return;
    }
    // rule 8: probe HD from SD
    if (this.canProbe(n)) this.startProbe();
  }

  private canProbe(n: number): boolean {
    return (
      this.mode === "auto" &&
      !this.pinned &&
      this.quality === "sd" &&
      this.pictureSeen &&
      this.pending === null &&
      n >= this.hdBlockedUntil &&
      (this.probeNow ||
        (n - this.sdSince >= 30 * SEC && n - this.lastStallAt >= 30 * SEC)) &&
      (this.active?.lag ?? 0) < 1.5
    );
  }

  // rule 9: pass only when clean: lag under 0.5 s (a stall fails the probe elsewhere)
  private probeClean(p: Run): boolean {
    return (p.lag ?? Number.POSITIVE_INFINITY) < 0.5;
  }

  private async pollStats(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const run of [this.active, this.pending]) {
        if (!run || run.dead) continue;
        const s = await run.engine.stats();
        if (run.dead) continue;
        if (s.bytes > run.bytes) {
          run.bytes = s.bytes;
          run.bytesAt = Date.now();
        }
      }
    } finally {
      this.polling = false;
    }
  }

  // rule 1: new engine in the hidden slot, swapped in on its first frame
  // A plain HD reconnect would cancel the SD run that is on its way.
  private rekick(): void {
    if (!this.active || this.sdRunPending()) return;
    this.clearShortfall();
    this.stopPending();
    this.pending = this.launch(this.quality, this.hiddenSlot(), false);
    this.deps.onNote?.("rekick");
  }

  private switchTo(q: Quality, userSwitch: boolean): void {
    this.stopPending();
    this.pending = this.launch(q, this.hiddenSlot(), false, userSwitch);
  }

  // A refused play on a pending engine: the visible picture is fine, so nothing is shown.
  private failPending(run: Run): void {
    if (run.probe) this.failProbe();
    else if (run.userSwitch) this.failSwitch();
    else this.stopPending();
  }

  private failSwitch(): void {
    const p = this.pending;
    if (!p) return;
    this.stopPending();
    this.deps.onSwitchFailed?.(p.quality);
  }

  // An SD run started by Auto from HD, or picked by the user, that has not drawn yet.
  private sdRunPending(): boolean {
    return (
      this.pending !== null &&
      !this.pending.probe &&
      this.pending.quality === "sd"
    );
  }

  private goSd(): boolean {
    const n = Date.now();
    if (
      this.mode !== "auto" ||
      this.quality !== "hd" ||
      !this.active ||
      this.noSub
    )
      return false;
    if (n - this.lastSwitchAt < 12 * SEC) return false;
    this.lastSwitchAt = n;
    this.switchTo("sd", false);
    return true;
  }

  private startProbe(): void {
    this.probeNow = false;
    this.pending = this.launch("hd", this.hiddenSlot(), true);
    this.deps.onNote?.("probe-start");
  }

  private passProbe(): void {
    const p = this.pending;
    if (!p) return;
    this.probeFails = 0;
    this.upgraded = true;
    this.swap(p);
    this.deps.onNote?.("probe-pass");
  }

  private failProbe(): void {
    if (!this.pending?.probe) return;
    this.stopPending();
    this.probeFails++;
    this.blockHd(this.probeFails);
    this.deps.onNote?.("probe-fail");
  }

  // rule 10: falling to SD right after an upgrade blocks HD with the same steps
  private blockHd(count: number): void {
    this.hdBlockedUntil = Math.max(
      this.hdBlockedUntil,
      Date.now() + at(BLOCK_MS, count - 1),
    );
  }

  private swap(run: Run): void {
    const n = Date.now();
    this.clearShortfall();
    this.lagWarmUntil = n + 3 * SEC;
    const old = this.active;
    this.pending = null;
    this.active = run;
    this.visible = run.slot;
    this.clearWait();
    this.deps.showSlot(run.slot);
    this.stopRun(old);
    if (run.quality !== this.quality) {
      this.quality = run.quality;
      this.stallTimes = [];
      if (run.quality === "sd") {
        this.sdSince = n;
        if (this.upgraded) {
          this.downFails++;
          this.blockHd(this.downFails);
        }
        this.upgraded = false;
      } else this.probeNow = false;
      if (this.mode === "auto" && !this.noSub)
        this.deps.onAutoQuality?.(run.quality);
      this.deps.onNote?.(run.quality === "sd" ? "quality-sd" : "quality-hd");
    }
    if (this.quality === "hd") this.hdCleanSince = n;
    this.stallSince = null;
    this.lagHighSince = null;
    this.progressSince = n;
    this.pictureSeen = true;
    this.reportQuality();
  }

  private enterStills(): void {
    this.stopRuns();
    this.setStills(true);
    this.stillsRetryAt = Date.now() + 20 * SEC;
    this.deps.onNote?.("stills");
  }
}
