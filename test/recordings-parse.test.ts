import { describe, expect, it } from "vitest";
import { parseRecordings, parseSummary } from "../src/recordings/parse";

const summary = [
  {
    day: "2026-12-28",
    hours: [
      { hour: "05", duration: "3600", events: "2" },
      { hour: 6, duration: 120 },
    ],
  },
];

describe("parseSummary", () => {
  it("reads a JSON string and an object to the same days", () => {
    const fromText = parseSummary(JSON.stringify(summary));
    const fromObject = parseSummary(summary);
    expect(fromText).toEqual(fromObject);
    expect(fromObject).toEqual([
      {
        day: "2026-12-28",
        hours: [
          { hour: 5, duration: 3600, events: 2 },
          { hour: 6, duration: 120, events: 0 },
        ],
      },
    ]);
  });

  it("skips a bad hour or day and keeps the rest", () => {
    const days = parseSummary([
      { day: "2026-12-27", hours: [{ hour: 24, duration: 10 }] },
      { day: "not a day", hours: [] },
      {
        day: "2026-12-28",
        hours: [
          { hour: 7, duration: "x" },
          { hour: 8, duration: 5 },
        ],
      },
      "junk",
    ]);
    expect(days).toEqual([
      { day: "2026-12-27", hours: [] },
      { day: "2026-12-28", hours: [{ hour: 8, duration: 5, events: 0 }] },
    ]);
  });

  it("throws on invalid JSON or a reply that is not a list", () => {
    expect(() => parseSummary("{not json")).toThrow();
    expect(() => parseSummary({ day: "2026-12-28" })).toThrow();
    expect(() => parseSummary("42")).toThrow();
  });
});

describe("parseRecordings", () => {
  it("reads numeric strings and drops spans that do not run forward", () => {
    const spans = parseRecordings(
      JSON.stringify([
        { start_time: "100.5", end_time: 160, camera: "x" },
        { start_time: 200, end_time: 200 },
        { start_time: 300, end_time: 250 },
        { start_time: "bad", end_time: 400 },
      ]),
    );
    expect(spans).toEqual([{ start: 100.5, end: 160 }]);
  });
});
