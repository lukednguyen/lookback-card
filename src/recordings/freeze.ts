export type FreezeAction = "none" | "nudge" | "reload" | "warn";

// Frames stopped for this long while playing count as a freeze.
const FROZEN_MS = 1500;
const WINDOW_MS = 60000;
const RELOAD_GAP_MS = 10000;
const WARN_AT = 4;

// Escalating answer to freezes (port of the reference card's ladder): nudge, then reload, then warn.
export class FreezeLadder {
  private events: number[] = [];
  private lastReload = -Infinity;
  private actedAt = -Infinity;

  // `lastFrameAtMs` is null before the first frame. Call only while playing.
  check(nowMs: number, lastFrameAtMs: number | null): FreezeAction {
    if (lastFrameAtMs === null) return "none";
    if (nowMs - Math.max(lastFrameAtMs, this.actedAt) <= FROZEN_MS)
      return "none";
    this.actedAt = nowMs;
    this.events = this.events.filter((t) => nowMs - t < WINDOW_MS);
    this.events.push(nowMs);
    if (this.events.length >= WARN_AT) return "warn";
    if (this.events.length >= 2 && nowMs - this.lastReload >= RELOAD_GAP_MS) {
      this.lastReload = nowMs;
      return "reload";
    }
    return "nudge";
  }
}
