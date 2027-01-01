import { clampTime, type Piece } from "../recordings/pieces";

export type Step = number | "start" | "end";

const SIGN: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

export function timelineKey(key: string, shift: boolean): Step | null {
  if (key === "Home") return "start";
  if (key === "End") return "end";
  if (key === "PageUp") return 600;
  if (key === "PageDown") return -600;
  const s = SIGN[key];
  return s ? s * (shift ? 60 : 10) : null;
}

export function clipKey(key: string, shift: boolean): number | null {
  const s = SIGN[key];
  return s ? s * (shift ? 10 : 1) : null;
}

// First recorded second of the local day of t, else that midnight.
export function dayStartTime(
  hours: Map<number, Piece[] | null>,
  t: number,
): number {
  const d = new Date(t * 1000);
  d.setHours(0, 0, 0, 0);
  const from = d.getTime() / 1000;
  d.setDate(d.getDate() + 1);
  const to = d.getTime() / 1000;
  let first = Number.POSITIVE_INFINITY;
  for (const [start, pieces] of hours) {
    if (start < from || start >= to) continue;
    // Not loaded yet: the hour's start stands in for its first piece.
    if (pieces === null) first = Math.min(first, start);
    else for (const p of pieces) first = Math.min(first, p[0]);
  }
  return Number.isFinite(first) ? first : from;
}

export function keyTarget(
  step: Step,
  from: number,
  min: number | null,
  now: number,
  hours: Map<number, Piece[] | null>,
): number {
  const t =
    step === "start"
      ? dayStartTime(hours, from)
      : step === "end"
        ? now
        : from + step;
  return clampTime(t, min, now);
}
