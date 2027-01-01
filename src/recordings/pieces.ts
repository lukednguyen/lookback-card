import type { DaySummary, Span } from "./parse";

// Recorded wall-clock run [start, end) in seconds. A playback piece adds its playable length: an
// overlap with the previous recording shortens the wall range, not the length it plays.
export type Piece = [number, number, number?];

export function playLen(p: Piece): number {
  return p[2] ?? p[1] - p[0];
}

const HOUR_S = 3600;
const FULL_HOUR_S = 3590;
const WINDOW_S = 1800;
const GAP_S = 2;
const EDGE_S = 60;

// The event list's day: a first or played time sets it, going live keeps it except for midnight on today.
export function listDay(
  current: number,
  time: number,
  live: boolean,
  lastToday: number,
  today: number,
): number {
  const day = dayStart(time);
  if (current === 0 || (!live && day !== current)) return day;
  return live && current === lastToday && today !== lastToday ? today : current;
}

// Local midnight of the day that holds t.

export function dayStart(t: number): number {
  const d = new Date(t * 1000);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

// Local midnight of the day after the one that holds t.
export function nextDay(t: number): number {
  return dayStart(t + 36 * 3600);
}

export function clampTime(t: number, min: number | null, now: number): number {
  return Math.min(Math.max(t, min ?? 0), now);
}

export function playWindow(
  t: number,
  min: number,
  now: number,
  recDelay: number,
): { a: number; b: number; ra: number; rb: number } {
  const a = Math.floor(Math.max(min, t - WINDOW_S));
  const b = Math.floor(Math.min(now - 10, t + WINDOW_S));
  return {
    a,
    b,
    ra: Math.floor(a + recDelay),
    rb: Math.ceil(b + recDelay),
  };
}

// Full hours get a piece; partial hours are null and are fetched per hour.
export function hoursFromSummary(
  days: DaySummary[],
): Map<number, Piece[] | null> {
  const hours = new Map<number, Piece[] | null>();
  for (const day of days) {
    for (const h of day.hours) {
      if (!(h.duration > 0)) continue;
      const start =
        Date.parse(`${day.day}T${String(h.hour).padStart(2, "0")}:00:00`) /
        1000;
      hours.set(
        start,
        h.duration >= FULL_HOUR_S ? [[start, start + HOUR_S]] : null,
      );
    }
  }
  return hours;
}

// Recordings inside one hour, merged over gaps under 2 s. The last run reaches the hour end when it is
// less than a minute old.
export function mergeHour(
  spans: Span[],
  hourStart: number,
  now: number,
): Piece[] {
  const end = hourStart + HOUR_S;
  const clipped = spans
    .map((s): Piece => [Math.max(s.start, hourStart), Math.min(s.end, end)])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: Piece[] = [];
  for (const [a, b] of clipped) {
    const last = out.at(-1);
    if (last && a - last[1] < GAP_S) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  const tail = out.at(-1);
  if (tail && now - tail[1] < EDGE_S) tail[1] = end;
  return out;
}

interface Item {
  s: number;
  e: number;
  d: number;
  off: number;
}

// Maps recordings to the playhead pieces of the VOD that runs from ra to rb.
// Each run start is placed by the median drift of its neighbours.
export function cap(
  spans: Span[],
  recDelay: number,
  ra: number,
  rb: number,
): Piece[] {
  const runs: Item[] = spans
    .map((x) => ({ s: x.start, e: x.end, d: x.end - x.start, off: 0 }))
    .filter((x) => x.d > 0)
    .sort((x, y) => x.s - y.s);
  const whole = runs.every((x) => Number.isInteger(x.s));
  const groups: Item[][] = [];
  for (const x of runs) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (group && last && Math.abs(x.s - last.e) <= GAP_S) group.push(x);
    else groups.push([x]);
  }
  const out: Piece[] = [];
  for (const group of groups) {
    let acc = 0;
    for (const y of group) {
      y.off = acc;
      acc += y.d;
    }
    group.forEach((x, k) => {
      let S = x.s;
      if (whole) {
        const w = group
          .slice(Math.max(0, k - 15), k + 16)
          .map((y) => y.s - y.off)
          .sort((p, q) => p - q);
        const lo = w[(w.length - 1) >> 1] ?? 0;
        const hi = w[w.length >> 1] ?? 0;
        const ph = (lo + hi) / 2 + 0.5;
        const g = ph + x.off - x.s;
        S = g >= -1.5 && g <= 1.2 ? ph + x.off : x.s + 0.5;
      }
      const m = S - recDelay;
      if (x.e >= ra && x.s <= rb) {
        const st = m + Math.max(0, ra - x.s);
        const en = m + x.d - Math.max(0, x.e - rb);
        if (en - st >= 0.1) out.push([st, en, en - st]);
      }
    });
  }
  // A recording that starts before the previous one ends keeps its own start; the previous wall range
  // ends there. Its playable length is unchanged.
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1];
    const cur = out[i];
    if (prev && cur && prev[1] > cur[0])
      prev[1] = Math.max(prev[0] + 0.1, cur[0]);
  }
  return out;
}

// Playhead position for wall time t. Past the last piece it is the last piece's end minus 1 s.
export function posAt(pieces: Piece[], t: number): number {
  let a = 0;
  for (const p of pieces) {
    const [s, e] = p;
    const len = playLen(p);
    if (t < s) return a;
    if (t < e) return a + ((t - s) * len) / (e - s);
    a += len;
  }
  return Math.max(0, a - 1);
}

// Wall time for playhead position pos.
export function timeAt(pieces: Piece[], pos: number): number {
  let p = pos;
  for (const piece of pieces) {
    const [s, e] = piece;
    const len = playLen(piece);
    if (p < len) return s + (p * (e - s)) / len;
    p -= len;
  }
  return pieces.at(-1)?.[1] ?? 0;
}

// Where a seek to t in a gap lands: the nearest piece edge.
export function nearestPiece(pieces: Piece[], t: number): number {
  let best: [number, number] | null = null;
  for (const [s, e] of pieces) {
    const c: [number, number] =
      t < s ? [s - t, s] : [t - e, Math.max(s, e - 10)];
    if (best === null || c[0] < best[0]) best = c;
  }
  return best?.[1] ?? t;
}

// Keeps the pieces' total equal to the player's length. Drift of 15 s or less moves the first piece's start.
export function reconcile(pieces: Piece[], total: number): Piece[] {
  const first = pieces[0];
  if (!first) return pieces;
  const x = total - pieces.reduce((q, p) => q + playLen(p), 0);
  if (Math.abs(x) <= 0.02 || Math.abs(x) > 15) return pieces;
  const [s, e] = first;
  const len = playLen(first);
  if (!(x > 0 || len > -x)) return pieces;
  return [[s - x, e, len + x], ...pieces.slice(1)];
}

// Local start of the hour that holds t.
export function hourStart(t: number): number {
  const d = new Date(t * 1000);
  d.setMinutes(0, 0, 0);
  return d.getTime() / 1000;
}
