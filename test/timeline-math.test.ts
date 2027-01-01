import { describe, expect, it } from "vitest";
import {
  bandEdge,
  coastStep,
  formatStripTime,
  releaseVelocity,
  tickStep,
  timeAtX,
  xOf,
} from "../src/ui/timeline-math";

describe("tick and position maths", () => {
  it("picks the smallest step with 110 px between labels", () => {
    expect(tickStep(400, 1800)).toBe(600);
    expect(tickStep(400, 3600)).toBe(1800);
    expect(tickStep(10, 1800)).toBe(21600);
  });

  it("maps time to x and back around the centre", () => {
    const x = xOf(1000, 1000, 360, 1800);
    expect(x).toBe(180);
    expect(timeAtX(x, 1000, 360, 1800)).toBe(1000);
    expect(timeAtX(0, 1000, 360, 1800)).toBe(100);
  });
});

describe("release and coast", () => {
  it("gives no fling for a slow or stale release", () => {
    expect(
      releaseVelocity(
        [
          [0, 0],
          [50, 1],
        ],
        60,
      ),
    ).toBe(0);
    expect(
      releaseVelocity(
        [
          [0, 0],
          [200, 500],
        ],
        1000,
      ),
    ).toBe(0);
  });

  it("flings with the last 100 ms of movement, capped at 4 px/ms", () => {
    expect(
      releaseVelocity(
        [
          [0, 0],
          [100, 300],
        ],
        110,
      ),
    ).toBe(3);
    expect(
      releaseVelocity(
        [
          [0, 0],
          [100, 2000],
        ],
        110,
      ),
    ).toBe(4);
  });

  it("slows the coast each step", () => {
    const { move, v } = coastStep(2, 100);
    expect(v).toBeCloseTo(2 * 0.998 ** 100);
    expect(move).toBeGreaterThan(0);
  });
});

describe("formatStripTime", () => {
  it("shows day, month and time in local time", () => {
    const t = Date.parse("2026-12-28T07:05:09") / 1000;
    expect(formatStripTime(t)).toBe("28/12  07:05:09");
  });
});

describe("bandEdge", () => {
  const base = {
    now: 1000,
    delay: 5,
    live: true,
    shown: 995,
    scrubbing: false,
  };

  it("is the shown time in live when it is within 10 s of the wall clock less the delay", () => {
    expect(bandEdge({ ...base, shown: 995 })).toBe(995);
    expect(bandEdge({ ...base, shown: 990.5 })).toBe(990.5);
  });

  it("is the wall clock less the delay in live when the shown time is 10 s or more behind it", () => {
    expect(bandEdge({ ...base, shown: 985 })).toBe(995);
    expect(bandEdge({ ...base, shown: 900 })).toBe(995);
  });

  it("is the wall clock less the delay when the shown time is ahead of it by 10 s or more", () => {
    expect(bandEdge({ ...base, shown: 1005 })).toBe(995);
  });

  it("is the wall clock less the delay outside live, even when the shown time is near it", () => {
    expect(bandEdge({ ...base, live: false, shown: 995 })).toBe(995);
    expect(bandEdge({ ...base, live: false, delay: 30, shown: 975 })).toBe(970);
  });

  it("is the wall clock less the delay while scrubbing, in live and in rec, whatever the shown time", () => {
    expect(bandEdge({ ...base, scrubbing: true, shown: 900 })).toBe(995);
    expect(bandEdge({ ...base, scrubbing: true, shown: 995 })).toBe(995);
    expect(
      bandEdge({ ...base, live: false, scrubbing: true, shown: 900 }),
    ).toBe(995);
  });
});
