import { describe, expect, it } from "vitest";
import {
  cap,
  clampTime,
  dayStart,
  hoursFromSummary,
  mergeHour,
  nearestPiece,
  playWindow,
  posAt,
  reconcile,
  timeAt,
} from "../src/recordings/pieces";

const H = 360000;

describe("mergeHour", () => {
  it("merges gaps under 2 s and splits longer gaps", () => {
    const pieces = mergeHour(
      [
        { start: H + 100, end: H + 200 },
        { start: H + 201, end: H + 300 },
        { start: H + 400, end: H + 500 },
      ],
      H,
      H + 10000,
    );
    expect(pieces).toEqual([
      [H + 100, H + 300],
      [H + 400, H + 500],
    ]);
  });

  it("clips to the hour and extends the last run to the hour end when it is fresh", () => {
    const pieces = mergeHour(
      [
        { start: H - 50, end: H + 30 },
        { start: H + 3000, end: H + 3500 },
      ],
      H,
      H + 3520,
    );
    expect(pieces).toEqual([
      [H, H + 30],
      [H + 3000, H + 3600],
    ]);
  });
});

describe("hoursFromSummary", () => {
  it("gives full hours a piece and partial hours null, skipping empty ones", () => {
    const hours = hoursFromSummary([
      {
        day: "2026-12-28",
        hours: [
          { hour: 5, duration: 3600, events: 2 },
          { hour: 6, duration: 120, events: 1 },
          { hour: 7, duration: 0, events: 0 },
        ],
      },
    ]);
    const h5 = Date.parse("2026-12-28T05:00:00") / 1000;
    const h6 = h5 + 3600;
    expect(hours.get(h5)).toEqual([[h5, h5 + 3600]]);
    expect(hours.get(h6)).toBeNull();
    expect(hours.size).toBe(2);
  });
});

describe("day and window helpers", () => {
  it("finds local midnight and the next midnight", () => {
    const noon = Date.parse("2026-12-28T15:30:00") / 1000;
    const day = dayStart(noon);
    expect(day).toBe(Date.parse("2026-12-28T00:00:00") / 1000);
  });

  it("clamps time to the earliest recording and to now", () => {
    expect(clampTime(5, null, 10)).toBe(5);
    expect(clampTime(-3, null, 10)).toBe(0);
    expect(clampTime(20, 3, 10)).toBe(10);
  });

  it("clips the window to the earliest recording and to 10 s before now", () => {
    expect(playWindow(5000, 4000, 6000, 0.5)).toEqual({
      a: 4000,
      b: 5990,
      ra: 4000,
      rb: 5991,
    });
    expect(playWindow(4100, 4000, 9000, 0)).toMatchObject({ a: 4000, b: 5900 });
  });
});

describe("cap", () => {
  it("places a whole-second run at its start and cuts it to the VOD range", () => {
    expect(cap([{ start: 1000, end: 1600 }], 0.5, 900, 1700)).toEqual([
      [1000, 1600, 600],
    ]);
    expect(cap([{ start: 1000, end: 1600 }], 0.5, 1100, 1300)).toEqual([
      [1100, 1300, 200],
    ]);
  });
});

describe("playhead mapping", () => {
  const pieces: [number, number][] = [
    [100, 160],
    [200, 260],
  ];

  it("maps wall time to playhead and back", () => {
    expect(posAt(pieces, 200)).toBe(60);
    expect(timeAt(pieces, 60)).toBe(200);
    expect(posAt(pieces, 130)).toBe(30);
    expect(timeAt(pieces, 30)).toBe(130);
    expect(timeAt(pieces, 90)).toBe(230);
  });

  it("ends at the last piece minus 1 s past the end", () => {
    expect(posAt(pieces, 300)).toBe(119);
  });

  it("snaps a gap time to the nearest piece edge", () => {
    expect(nearestPiece(pieces, 185)).toBe(200);
    expect(nearestPiece(pieces, 90)).toBe(100);
  });
});

describe("reconcile", () => {
  it("moves the first start by a drift of 15 s or less and leaves bigger drift alone", () => {
    expect(
      reconcile(
        [
          [0, 10],
          [20, 30],
        ],
        21,
      ),
    ).toEqual([
      [-1, 10, 11],
      [20, 30],
    ]);
    expect(
      reconcile(
        [
          [0, 10],
          [20, 30],
        ],
        100,
      ),
    ).toEqual([
      [0, 10],
      [20, 30],
    ]);
  });
});
