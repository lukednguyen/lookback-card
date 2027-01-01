export interface Span {
  start: number;
  end: number;
}

export interface HourSummary {
  hour: number;
  duration: number;
  events: number;
}

// day is YYYY-MM-DD in the local time zone.
export interface DaySummary {
  day: string;
  hours: HourSummary[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// The integration may pass a reply on still encoded as JSON text.
export function decode(x: unknown): unknown {
  return typeof x === "string" ? JSON.parse(x) : x;
}

export function parseSummary(x: unknown): DaySummary[] {
  const days: DaySummary[] = [];
  for (const item of list(x)) {
    const day = rec(item);
    if (!day || typeof day.day !== "string" || !DAY.test(day.day)) continue;
    if (!Array.isArray(day.hours)) continue;
    const hours: HourSummary[] = [];
    for (const h of day.hours) {
      const o = rec(h);
      const hour = num(o?.hour);
      const duration = num(o?.duration);
      if (!o || hour === null || duration === null) continue;
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
      hours.push({ hour, duration, events: num(o.events) ?? 0 });
    }
    days.push({ day: day.day, hours });
  }
  return days;
}

export function parseRecordings(x: unknown): Span[] {
  const spans: Span[] = [];
  for (const item of list(x)) {
    const o = rec(item);
    const start = num(o?.start_time);
    const end = num(o?.end_time);
    if (start === null || end === null || end <= start) continue;
    spans.push({ start, end });
  }
  return spans;
}

function list(x: unknown): unknown[] {
  const v = decode(x);
  if (!Array.isArray(v))
    throw new Error("lookback-card: recordings reply is not a list");
  return v;
}

export function rec(x: unknown): Record<string, unknown> | null {
  return typeof x === "object" && x !== null
    ? (x as Record<string, unknown>)
    : null;
}

// Numbers may arrive as numeric strings.
export function num(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}
