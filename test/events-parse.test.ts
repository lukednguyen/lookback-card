import { describe, expect, it } from "vitest";
import { parseEvents } from "../src/events/parse";

const raw = [
  {
    id: "a1",
    camera: "front_door",
    label: "person",
    sub_label: ["Lan", 0.9],
    start_time: 1000.5,
    end_time: null,
    zones: ["lan_can"],
    has_snapshot: true,
  },
  {
    id: "b2",
    camera: "front_door",
    label: "cat",
    sub_label: null,
    start_time: "2000",
    end_time: "2030",
  },
  { id: "bad", camera: "front_door", label: "car", start_time: "x" },
  "not an object",
];

describe("parseEvents", () => {
  it("reads a JSON string and an object to the same events", () => {
    expect(parseEvents(JSON.stringify(raw))).toEqual(parseEvents(raw));
  });

  it("keeps the name from a sub_label list, null and string forms", () => {
    const [a, b] = parseEvents(raw);
    expect(a).toEqual({
      id: "a1",
      camera: "front_door",
      label: "person",
      subLabel: "Lan",
      start: 1000.5,
      end: null,
      zones: ["lan_can"],
      hasSnapshot: true,
    });
    expect(b?.subLabel).toBeNull();
    expect(b?.start).toBe(2000);
    expect(b?.end).toBe(2030);
    expect(b?.zones).toEqual([]);
    expect(b?.hasSnapshot).toBe(false);
  });

  it("skips malformed items and keeps the rest", () => {
    expect(parseEvents(raw).map((e) => e.id)).toEqual(["a1", "b2"]);
  });

  it("throws when the reply is not a list", () => {
    expect(() => parseEvents({ events: [] })).toThrow();
    expect(() => parseEvents("{bad json")).toThrow();
  });
});
