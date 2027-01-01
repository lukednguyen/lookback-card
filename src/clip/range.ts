import type { Piece } from "../recordings/pieces";
export const MIN_CLIP_S = 5;
export const MAX_CLIP_S = 300;
export const DEFAULT_CLIP_S = 30;

// `lo` is the first recorded second, `hi` the last one that may be asked for (now minus 10 s).
export interface ClipBounds {
  lo: number;
  hi: number;
}

// `end` is null while the event is still running.
export interface EventSpan {
  start: number;
  end: number | null;
}

// Start and end of a new clip: the event under the playhead, else 30 s from the playhead.
// The event is cut to 300 s and grown to 5 s, inside the bounds.
export function initialRange(
  t: number,
  bounds: ClipBounds,
  event: EventSpan | null,
): [number, number] {
  const { lo, hi } = bounds;
  if (event) {
    const a = Math.max(lo, Math.floor(event.start));
    const e = event.end === null ? hi : Math.ceil(event.end);
    let b = Math.min(hi, e);
    if (b - a > MAX_CLIP_S) b = a + MAX_CLIP_S;
    if (b - a < MIN_CLIP_S) b = Math.min(hi, a + MIN_CLIP_S);
    return [a, Math.max(b, a)];
  }
  const a = Math.max(lo, Math.min(Math.floor(t), hi - MIN_CLIP_S));
  const b = Math.min(a + DEFAULT_CLIP_S, hi);
  return [a, b];
}

// Start handle dragged to `tf`: at least 5 s and at most 300 s before the end.
export function dragStart(tf: number, end: number, lo: number): number {
  return Math.max(
    Math.max(lo, end - MAX_CLIP_S),
    Math.min(tf, end - MIN_CLIP_S),
  );
}

// End handle dragged to `tf`: at least 5 s and at most 300 s after the start.
export function dragEnd(tf: number, start: number, hi: number): number {
  return Math.min(
    Math.min(hi, start + MAX_CLIP_S),
    Math.max(tf, start + MIN_CLIP_S),
  );
}

// Window shown by the strip: 180 to 450 s, with the range in the middle.
export function stripWindow(a: number, b: number): [number, number] {
  const w = Math.min(450, Math.max(180, 1.5 * (b - a)));
  const c = (a + b) / 2;
  return [c - w / 2, c - w / 2 + w];
}

// Pans the window, keeping its span, so that `at` is not within 10 % of an edge.
export function followWindow(
  win: [number, number],
  at: number,
): [number, number] {
  const [w0, w1] = win;
  const margin = (w1 - w0) * 0.1;
  const shift = Math.min(0, at - margin - w0) + Math.max(0, at + margin - w1);
  return [w0 + shift, w1 + shift];
}

// Gap length, in seconds, that counts as missing: shorter gaps are between two files.
export const REAL_GAP_S = 2;

// The recorded pieces with the gaps under REAL_GAP_S joined.
export function recordedRuns(segs: Piece[]): Piece[] {
  const runs: Piece[] = [];
  for (const [s, e] of [...segs].sort((p, q) => p[0] - q[0])) {
    const last = runs.at(-1);
    if (last && s - last[1] < REAL_GAP_S) last[1] = Math.max(last[1], e);
    else runs.push([s, e]);
  }
  return runs;
}

// The real gaps (REAL_GAP_S or longer) inside [a, b], edges included.
export function realGaps(segs: Piece[], a: number, b: number): Piece[] {
  const out: Piece[] = [];
  let from = a;
  for (const [s, e] of recordedRuns(segs)) {
    if (s > from) out.push([from, Math.min(s, b)]);
    from = Math.max(from, e);
    if (from >= b) break;
  }
  if (from < b) out.push([from, b]);
  return out.filter(([x, y]) => y - x >= REAL_GAP_S);
}

// How much of [a, b] is recorded: none, some (partial) or all of it.
export function coverage(
  segs: Piece[],
  a: number,
  b: number,
): "none" | "partial" | "full" {
  let o = 0;
  for (const [s, e] of segs) o += Math.max(0, Math.min(e, b) - Math.max(s, a));
  if (o <= 0) return "none";
  const missing = realGaps(segs, a, b).reduce((n, [x, y]) => n + y - x, 0);
  return missing < 1 ? "full" : "partial";
}

// Time label on the strip and the dialog: `HH:mm:ss` today, else `dd/mm HH:mm:ss`.
export function clockText(t: number, now: number): string {
  const d = new Date(t * 1000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  const hms = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  if (d.toDateString() === new Date(now * 1000).toDateString()) return hms;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hms}`;
}

// Whether the strip window moved since the drag began.
export function windowMoved(
  from: [number, number],
  to: [number, number],
): boolean {
  return from[0] !== to[0] || from[1] !== to[1];
}

// A range that ends outside the strip window needs a new window.
export function outsideWindow(
  win: [number, number],
  a: number,
  b: number,
): boolean {
  return b <= win[0] || a >= win[1];
}

// Whether [a, b] lies inside the span of the last read; no span means nothing is loaded yet.
export function inLoaded(
  loaded: [number, number] | null,
  a: number,
  b: number,
): boolean {
  return loaded !== null && a >= loaded[0] && b <= loaded[1];
}
