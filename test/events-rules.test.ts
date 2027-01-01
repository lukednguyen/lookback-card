import { describe, expect, it } from "vitest";
import type { FrigateEvent } from "../src/events/parse";
import {
  eventAt,
  isSuspect,
  passes,
  type SuspectRule,
  who,
} from "../src/events/rules";

function ev(over: Partial<FrigateEvent>): FrigateEvent {
  return {
    id: "x",
    camera: "front_door",
    label: "person",
    subLabel: null,
    start: 1000,
    end: 1010,
    zones: [],
    hasSnapshot: false,
    ...over,
  };
}

const rule: SuspectRule = {
  fromZone: "_lan_can",
  withoutZone: "_cua",
  since: 500,
  label: "Nghi trèo vào",
};

describe("who and passes", () => {
  it("drops unknown and none names and trims the rest", () => {
    expect(who(ev({ subLabel: " Lan " }))).toBe("Lan");
    expect(who(ev({ subLabel: "unknown" }))).toBe("");
    expect(who(ev({ subLabel: "None" }))).toBe("");
    expect(who(ev({ subLabel: null }))).toBe("");
  });

  it("filters by name and lets only persons through a name filter", () => {
    const lan = ev({ subLabel: "Lan" });
    expect(passes(lan, "")).toBe(true);
    expect(passes(lan, "Lan")).toBe(true);
    expect(passes(lan, "Minh")).toBe(false);
    expect(passes(ev({ label: "cat", subLabel: "Lan" }), "Lan")).toBe(false);
  });
});

describe("isSuspect", () => {
  it("is off when no rule is configured", () => {
    const e = ev({ zones: ["front_lan_can"] });
    expect(isSuspect(e, [e], null, 5000)).toBe(false);
  });

  it("flags a person from the first zone and not the second", () => {
    const e = ev({ start: 1000, zones: ["front_lan_can"] });
    expect(isSuspect(e, [e], rule, 5000)).toBe(true);
  });

  it("does not flag before since, for non-persons, or with the second zone", () => {
    const early = ev({ start: 100, zones: ["front_lan_can"] });
    expect(isSuspect(early, [early], rule, 5000)).toBe(false);
    const cat = ev({ label: "cat", zones: ["front_lan_can"] });
    expect(isSuspect(cat, [cat], rule, 5000)).toBe(false);
    const gate = ev({ zones: ["front_cua", "front_lan_can"] });
    expect(isSuspect(gate, [gate], rule, 5000)).toBe(false);
  });

  it("is not flagged when another person used the second zone just before", () => {
    const e = ev({ start: 1000, zones: ["front_lan_can"] });
    const other = ev({ id: "o", start: 900, end: 1001, zones: ["front_cua"] });
    expect(isSuspect(e, [e, other], rule, 5000)).toBe(false);
  });
});

describe("eventAt", () => {
  const a = ev({ id: "a", start: 1000, end: 1020 });
  const b = ev({ id: "b", start: 1010, end: null });

  it("returns the event running at t, the later start first", () => {
    expect(eventAt([a, b], 1015, 1100)?.id).toBe("b");
    expect(eventAt([a, b], 1005, 1100)?.id).toBe("a");
    expect(eventAt([a, b], 999, 1100)).toBeNull();
  });

  it("runs an ongoing event to now and pads short events", () => {
    expect(eventAt([b], 1090, 1100)?.id).toBe("b");
    const short = ev({ id: "s", start: 1000, end: 1000.5 });
    expect(eventAt([short], 1002, 1100)).toBeNull();
    expect(eventAt([short], 1002, 1100, 3)?.id).toBe("s");
  });
});
