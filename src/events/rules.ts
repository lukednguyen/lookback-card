import type { FrigateEvent } from "./parse";

// Zone names end with these suffixes, as the zones of the reference setup do.
export interface SuspectRule {
  fromZone: string;
  withoutZone: string;
  // Events that start before this time (seconds) are never flagged.
  since: number;
  label: string;
}

// A bar on the timeline. end is null while the event is going on.
export interface Mark {
  key: string;
  start: number;
  end: number | null;
  flagged: boolean;
}

export function eventKey(e: FrigateEvent): string {
  return `${e.camera}|${e.id}`;
}

// The name the recogniser gave, or "" when there is none.
export function who(e: FrigateEvent): string {
  const name = (e.subLabel ?? "").trim();
  return name !== "" && !/^(unknown|none)$/i.test(name) ? name : "";
}

// Filter: "" shows all events; a name shows the persons with that name.
export function passes(e: FrigateEvent, name: string): boolean {
  return name === "" || (e.label === "person" && who(e) === name);
}

// Person events that entered from the first zone and did not go on to the second one.
export function isSuspect(
  e: FrigateEvent,
  all: FrigateEvent[],
  rule: SuspectRule | null,
  now: number,
): boolean {
  if (!rule || e.label !== "person" || e.start < rule.since) return false;
  const i = e.zones.findIndex((z) => z.endsWith(rule.fromZone));
  const k = e.zones.findIndex((z) => z.endsWith(rule.withoutZone));
  if (i < 0 || (k >= 0 && k < i)) return false;
  const s = e.start;
  const others = all.filter(
    (o) => o !== e && o.camera === e.camera && o.label === "person",
  );
  if (
    others.some(
      (o) =>
        o.start <= s &&
        (o.end ?? now) >= s - 300 &&
        o.zones.some((z) => z.endsWith(rule.withoutZone)),
    )
  )
    return false;
  return !others.some(
    (o) => o.zones.length > 0 && o.start < s - 20 && (o.end ?? now) >= s,
  );
}

// The event on screen at t: the latest start, then the lower id. A running event lasts to now.
// minS is the shortest span an event takes on screen, in seconds.
// The event tapped in the list. It stays selected, even where another event overlaps, while the
// shown time is from 10 s before its start to its shown end. Cleared by the user's seek, skip,
// live, alert, camera or day change.
export class TappedEvent {
  private event: FrigateEvent | null = null;

  set(e: FrigateEvent): void {
    this.event = e;
  }

  clear(): void {
    this.event = null;
  }

  // The tapped event while `t` is in its window and it is still listed; otherwise null, and it is forgotten.
  at(
    list: FrigateEvent[],
    t: number,
    now: number,
    minS: number,
  ): FrigateEvent | null {
    const e = this.event;
    if (!e) return null;
    const end = Math.max(e.end ?? now, e.start + minS);
    const inWindow = t >= e.start - 10 && t <= end;
    const key = eventKey(e);
    if (inWindow && list.some((x) => eventKey(x) === key)) return e;
    this.event = null;
    return null;
  }
}

export function eventAt(
  list: FrigateEvent[],
  t: number,
  now: number,
  minS = 0,
): FrigateEvent | null {
  let best: FrigateEvent | null = null;
  for (const e of list) {
    const end = Math.max(e.end ?? now, e.start + minS);
    if (t < e.start || t > end) continue;
    if (
      best === null ||
      e.start > best.start ||
      (e.start === best.start && e.id < best.id)
    )
      best = e;
  }
  return best;
}
