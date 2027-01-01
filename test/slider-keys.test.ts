import { describe, expect, it } from "vitest";
import type { Piece } from "../src/recordings/pieces";
import {
  clipKey,
  dayStartTime,
  keyTarget,
  timelineKey,
} from "../src/ui/slider-keys";

const localMidnight = (y: number, m: number, d: number): number =>
  new Date(y, m, d, 0, 0, 0).getTime() / 1000;

describe("timelineKey", () => {
  it("moves by 10 s and by 60 s with Shift", () => {
    expect(timelineKey("ArrowRight", false)).toBe(10);
    expect(timelineKey("ArrowUp", false)).toBe(10);
    expect(timelineKey("ArrowLeft", false)).toBe(-10);
    expect(timelineKey("ArrowDown", false)).toBe(-10);
    expect(timelineKey("ArrowRight", true)).toBe(60);
    expect(timelineKey("ArrowLeft", true)).toBe(-60);
  });

  it("maps Page keys to 10 minutes and Home and End to the ends", () => {
    expect(timelineKey("PageUp", false)).toBe(600);
    expect(timelineKey("PageDown", true)).toBe(-600);
    expect(timelineKey("Home", false)).toBe("start");
    expect(timelineKey("End", false)).toBe("end");
  });

  it("gives null for any other key", () => {
    expect(timelineKey("a", false)).toBeNull();
    expect(timelineKey("Enter", false)).toBeNull();
  });
});

describe("clipKey", () => {
  it("moves by 1 s and by 10 s with Shift", () => {
    expect(clipKey("ArrowRight", false)).toBe(1);
    expect(clipKey("ArrowDown", false)).toBe(-1);
    expect(clipKey("ArrowRight", true)).toBe(10);
    expect(clipKey("ArrowLeft", true)).toBe(-10);
  });

  it("gives null for any other key", () => {
    expect(clipKey("Home", false)).toBeNull();
  });
});

describe("keyTarget", () => {
  const now = 2_000_000;
  const empty = new Map<number, Piece[] | null>();

  it("adds the step to the shown time", () => {
    expect(keyTarget(10, 1000, null, now, empty)).toBe(1010);
    expect(keyTarget(-600, 1000, null, now, empty)).toBe(400);
  });

  it("clamps to the earliest time and to now", () => {
    expect(keyTarget(-600, 1000, 900, now, empty)).toBe(900);
    expect(keyTarget(10, now - 5, null, now, empty)).toBe(now);
  });

  it("End goes to now", () => {
    expect(keyTarget("end", 1000, null, now, empty)).toBe(now);
  });

  it("Home goes to the first piece of the shown day", () => {
    const day = localMidnight(2026, 11, 30);
    const hours = new Map<number, Piece[] | null>([
      [day + 3600, [[day + 3900, day + 4000]]],
      [day + 7200, [[day + 7300, day + 7400]]],
    ]);
    expect(keyTarget("start", day + 5000, null, day + 9000, hours)).toBe(
      day + 3900,
    );
  });

  it("Home goes to the start of a day whose hour is not loaded", () => {
    const day = localMidnight(2026, 11, 30);
    const hours = new Map<number, Piece[] | null>([[day + 3600, null]]);
    expect(keyTarget("start", day + 5000, null, day + 9000, hours)).toBe(
      day + 3600,
    );
  });

  it("Home goes to the day start when nothing is recorded", () => {
    const day = localMidnight(2026, 11, 30);
    expect(keyTarget("start", day + 5000, null, day + 9000, new Map())).toBe(
      day,
    );
  });
});

describe("dayStartTime", () => {
  it("ignores hours of other days", () => {
    const day = localMidnight(2026, 11, 30);
    const hours = new Map<number, Piece[] | null>([
      [day - 3600, [[day - 3000, day - 2000]]],
      [day + 36000, [[day + 36100, day + 36200]]],
    ]);
    expect(dayStartTime(hours, day + 5000)).toBe(day + 36100);
  });

  it("gives the midnight of the local day when the day is empty", () => {
    const day = localMidnight(2026, 11, 30);
    expect(dayStartTime(new Map([[day, []]]), day + 1)).toBe(day);
  });
});
