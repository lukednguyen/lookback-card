import { describe, expect, it } from "vitest";
import type { FrigateEvent } from "../src/events/parse";
import { TappedEvent } from "../src/events/rules";

const ev = (id: string, start: number, end: number | null): FrigateEvent => ({
  id,
  camera: "cam",
  label: "person",
  subLabel: null,
  start,
  end,
  zones: [],
  hasSnapshot: false,
});

const NOW = 10_000;
const MIN = 3;

describe("TappedEvent", () => {
  it("is selected at once, even where it overlaps an earlier event", () => {
    // Event a runs 100 to 140; the tapped b starts at 115, so at 112 (b's seek lead) a also covers t.
    const a = ev("a", 100, 140);
    const b = ev("b", 115, 155);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([a, b], 112, NOW, MIN)).toBe(b);
  });

  it("stays selected 4 s after the pick, while the time is inside the event", () => {
    const b = ev("b", 115, 155);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([b], 112, NOW, MIN)).toBe(b);
    expect(tapped.at([b], 116, NOW, MIN)).toBe(b);
  });

  it("keeps the window from 10 s before the start", () => {
    const b = ev("b", 115, 155);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([b], 105, NOW, MIN)).toBe(b);
    expect(tapped.at([b], 104.9, NOW, MIN)).toBeNull();
  });

  it("drops the pick after the event's shown end, and does not come back", () => {
    const b = ev("b", 115, 120);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([b], 119.9, NOW, MIN)).toBe(b);
    expect(tapped.at([b], 120.1, NOW, MIN)).toBeNull();
    expect(tapped.at([b], 118, NOW, MIN)).toBeNull();
  });

  it("uses now for an event still going on", () => {
    const b = ev("b", 115, null);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([b], NOW - 1, NOW, MIN)).toBe(b);
  });

  it("drops the pick when the event is no longer listed, for example after a filter", () => {
    const b = ev("b", 115, 155);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([], 116, NOW, MIN)).toBeNull();
    expect(tapped.at([b], 116, NOW, MIN)).toBeNull();
  });

  it("is dropped by clear, as the user's seek, skip, live, alert, camera or day change does", () => {
    const b = ev("b", 115, 155);
    const tapped = new TappedEvent();
    tapped.set(b);
    tapped.clear();
    expect(tapped.at([b], 116, NOW, MIN)).toBeNull();
  });

  it("matches a reloaded event by key, not by object", () => {
    const b = ev("b", 115, 155);
    const tapped = new TappedEvent();
    tapped.set(b);
    expect(tapped.at([ev("b", 115, 155)], 116, NOW, MIN)).not.toBeNull();
  });
});
