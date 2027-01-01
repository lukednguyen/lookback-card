import { decode, num, rec } from "../recordings/parse";

export interface FrigateEvent {
  id: string;
  camera: string;
  label: string;
  // The recognised name (sub_label), or null.
  subLabel: string | null;
  start: number;
  // null while the event is still going on.
  end: number | null;
  zones: string[];
  hasSnapshot: boolean;
}

// The reply may be JSON text, as the integration sends it. Bad items are skipped.
export function parseEvents(x: unknown): FrigateEvent[] {
  const v = decode(x);
  if (!Array.isArray(v))
    throw new Error("lookback-card: events reply is not a list");
  const out: FrigateEvent[] = [];
  for (const item of v) {
    const e = one(item);
    if (e) out.push(e);
  }
  return out;
}

function one(x: unknown): FrigateEvent | null {
  const o = rec(x);
  if (!o) return null;
  if (typeof o.id !== "string" || typeof o.camera !== "string") return null;
  if (typeof o.label !== "string") return null;
  const start = num(o.start_time);
  if (start === null) return null;
  let end: number | null = null;
  if (o.end_time !== null && o.end_time !== undefined) {
    end = num(o.end_time);
    if (end === null) return null;
  }
  return {
    id: o.id,
    camera: o.camera,
    label: o.label,
    subLabel: subLabel(o.sub_label),
    start,
    end,
    zones: Array.isArray(o.zones)
      ? o.zones.filter((z): z is string => typeof z === "string")
      : [],
    hasSnapshot: o.has_snapshot === true,
  };
}

// May be null, a string, or a list whose first item is the name.
function subLabel(v: unknown): string | null {
  const first = Array.isArray(v) ? v[0] : v;
  return typeof first === "string" ? first : null;
}
