import type { Piece } from "../recordings/pieces";
import { recordedRuns } from "./range";

// Pictures across the strip window: one per eighth of it.
export const FILM_SLOTS = 8;

export interface Slot {
  i: number;
  t0: number;
  t1: number;
  // Recorded second the picture is taken at; null when the slot has no recording of a full second.
  at: number | null;
}

// Each slot's picture: its middle when recorded, else the nearest recorded second inside the slot.
export function slotTimes(
  w0: number,
  w1: number,
  segs: Piece[],
  n = FILM_SLOTS,
): Slot[] {
  const runs = recordedRuns(segs);
  const step = (w1 - w0) / n;
  const out: Slot[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = w0 + i * step;
    const t1 = t0 + step;
    const mid = (t0 + t1) / 2;
    let at: number | null = null;
    let best = Infinity;
    for (const [s, e] of runs) {
      if (mid >= s && mid < e) {
        at = mid;
        best = 0;
        break;
      }
      const lo = Math.max(s, t0);
      const hi = Math.min(e, t1);
      if (hi - lo < 1) continue;
      const p = Math.min(Math.max(mid, lo), hi - 1);
      if (Math.abs(p - mid) < best) {
        best = Math.abs(p - mid);
        at = p;
      }
    }
    out.push({ i, t0, t1, at });
  }
  return out;
}

// Slot indexes from the middle of the window outwards; on a tie the lower index first.
export function slotOrder(n = FILM_SLOTS): number[] {
  const mid = (n - 1) / 2;
  return Array.from({ length: n }, (_, i) => i).sort(
    (p, q) => Math.abs(p - mid) - Math.abs(q - mid) || p - q,
  );
}
