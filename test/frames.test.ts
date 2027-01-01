import { describe, expect, it } from "vitest";
import { LagTracker } from "../src/live/frames";

describe("LagTracker", () => {
  it("reads about 0 when the buffer end moves with the clock", () => {
    const t = new LagTracker();
    for (let s = 0; s < 20; s++) t.sample(1000 + s - 1, 1000 + s);
    expect(t.lag()).toBeLessThan(0.05);
  });

  it("grows when playback falls behind the clock", () => {
    const t = new LagTracker();
    for (let s = 0; s < 20; s++) t.sample(1000 + s * 0.5, 1000 + s);
    expect(t.lag()).toBeGreaterThan(2.5);
  });

  it("resets its floor when the buffer end jumps back", () => {
    const t = new LagTracker();
    for (let s = 0; s < 20; s++) t.sample(1000 + s * 0.5, 1000 + s);
    t.sample(1000, 1020);
    expect(t.lag()).toBe(0);
  });

  it("has no behind value before the first sample", () => {
    const t = new LagTracker();
    expect(t.behind(1000, 5)).toBeNull();
  });

  it("is the buffer end, less the floor, minus the position", () => {
    const t = new LagTracker();
    for (let s = 0; s < 20; s++) t.sample(1000 + s - 1, 1000 + s);
    // Floor is 1 s here: the newest data is at 1019, the playhead at 1015.
    expect(t.behind(1020, 1015)).toBeCloseTo(4, 1);
  });

  it("measures again after a jump reset", () => {
    const t = new LagTracker();
    for (let s = 0; s < 20; s++) t.sample(1000 + s * 0.5, 1000 + s);
    t.sample(1000, 1020);
    expect(t.behind(1020, 1000)).toBeCloseTo(0, 1);
  });
});

describe("LagTracker arriving", () => {
  it("is true only when the buffer end moved forward since the last sample", () => {
    const t = new LagTracker();
    t.sample(10, 100);
    expect(t.arriving).toBe(false);
    t.sample(11, 101);
    expect(t.arriving).toBe(true);
    t.sample(11, 102);
    expect(t.arriving).toBe(false);
  });
});
