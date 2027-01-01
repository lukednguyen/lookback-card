// Live pacing: start and stall holds, buffer target, catch-up and buffer reconnect.
// Pure decisions here; go2rtc.ts applies them to the video.

export const HD_TARGET_S = 1.5;
export const SD_TARGET_S = 2;
export const MAX_TARGET_S = 4;
export const TARGET_STEP_S = 0.5;
export const TARGET_DECAY_MS = 180_000;
export const START_HOLD_MS = 3000;
export const STALL_HOLD_MS = 4000;
export const SEEK_OVER_S = 4;
export const SAFARI_SEEK_GAP_MS = 10_000;
export const SLOW_RATE = 0.95;
export const FAST_RATE = 1.05;
export const RECONNECT_GAP_S = 10;
export const RECONNECT_MS = 3000;

export function targetFor(sub: boolean): number {
  return sub ? SD_TARGET_S : HD_TARGET_S;
}

export function isSafari(ua: string): boolean {
  return (
    /iPad|iPhone|iPod/.test(ua) || /^((?!chrome|android).)*safari/i.test(ua)
  );
}

export function raisedTarget(tgt: number): number {
  return Math.min(MAX_TARGET_S, tgt + TARGET_STEP_S);
}

export function decayedTarget(
  tgt: number,
  since: number,
  now: number,
): { tgt: number; since: number } {
  if (tgt > HD_TARGET_S && now - since > TARGET_DECAY_MS)
    return { tgt: Math.max(HD_TARGET_S, tgt - TARGET_STEP_S), since: now };
  return { tgt, since };
}

export function holdEnds(
  ahead: number,
  tgt: number,
  elapsed: number,
  max: number,
): boolean {
  return ahead >= tgt || elapsed > max;
}

export interface CatchUp {
  // Seek the video to `buffered end - target` when set.
  seek: boolean;
  // New playback rate when set; undefined keeps the current one.
  rate?: number;
}

export function catchUp(
  gap: number,
  tgt: number,
  safari: boolean,
  now: number,
  lastSeek: number,
): CatchUp {
  if (
    gap > tgt + SEEK_OVER_S &&
    (!safari || now - lastSeek > SAFARI_SEEK_GAP_MS)
  )
    return { seek: true };
  if (safari) return { seek: false };
  if (gap < tgt * 0.5) return { seek: false, rate: SLOW_RATE };
  if (gap > tgt + 0.8) return { seek: false, rate: FAST_RATE };
  if (gap < tgt + 0.2) return { seek: false, rate: 1 };
  return { seek: false };
}

export interface PaceStep {
  hold: boolean;
  // Video paused by the hold, or played when the hold ends.
  play: boolean;
  catchUp: CatchUp | null;
  reconnect: boolean;
  target: number;
}

// One clock per engine. `tick` returns what the engine must apply; it never touches the video.
export class Pace {
  target: number;
  private since = 0;
  private holdSince: number;
  private holdMax: number;
  private holding = true;
  private gapHighSince: number | null = null;
  private lastSeek = 0;
  private readonly safari: boolean;

  constructor(sub: boolean, now: number, safari: boolean) {
    this.target = targetFor(sub);
    this.holdSince = now;
    this.holdMax = START_HOLD_MS;
    this.safari = safari;
  }

  get hold(): boolean {
    return this.holding;
  }

  // Stall: target up, and hold again.
  stall(now: number): void {
    this.target = raisedTarget(this.target);
    this.since = now;
    this.holdSince = now;
    this.holdMax = STALL_HOLD_MS;
    this.holding = true;
  }

  tick(
    now: number,
    v: { end: number | null; currentTime: number; rate: number },
  ): PaceStep {
    const decayed = decayedTarget(this.target, this.since, now);
    this.target = decayed.tgt;
    this.since = decayed.since;
    const ahead = v.end === null ? 0 : v.end - v.currentTime;
    if (this.holding) {
      if (holdEnds(ahead, this.target, now - this.holdSince, this.holdMax)) {
        this.holding = false;
        return this.step(true, null, false);
      }
      return this.step(false, null, false);
    }
    if (v.end === null) return this.step(false, null, false);
    const cu = catchUp(ahead, this.target, this.safari, now, this.lastSeek);
    if (cu.seek && this.safari) this.lastSeek = now;
    let reconnect = false;
    if (ahead > RECONNECT_GAP_S) {
      this.gapHighSince ??= now;
      if (now - this.gapHighSince > RECONNECT_MS) {
        reconnect = true;
        this.gapHighSince = null;
      }
    } else this.gapHighSince = null;
    return this.step(false, cu, reconnect);
  }

  private step(
    play: boolean,
    catchUp: CatchUp | null,
    reconnect: boolean,
  ): PaceStep {
    return {
      hold: this.holding,
      play,
      catchUp,
      reconnect,
      target: this.target,
    };
  }
}
