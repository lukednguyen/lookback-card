import { describe, expect, it } from "vitest";
import { LiveClock, liveAt, smoothLive } from "../src/live-clock";

describe("liveAt", () => {
  it("is now minus the delay when nothing is buffered behind", () => {
    expect(liveAt(1000, 0.5, null)).toBe(999.5);
  });

  it("subtracts the buffered seconds on top of the delay", () => {
    expect(liveAt(1000, 0.5, 8)).toBe(991.5);
  });

  it("never passes now, even with a negative buffer position", () => {
    expect(liveAt(1000, 0.5, -4)).toBe(1000);
  });
});

describe("smoothLive", () => {
  it("takes the first value as it is", () => {
    expect(smoothLive(null, 50)).toBe(50);
  });

  it("caps a small forward step at 0.375 s", () => {
    expect(smoothLive(10, 10.4)).toBeCloseTo(10.375, 10);
  });

  it("takes a difference of 0.5 s at once", () => {
    expect(smoothLive(10, 10.5)).toBe(10.5);
  });

  it("keeps the previous value on a small step back", () => {
    expect(smoothLive(10, 9.8)).toBe(10);
  });
});

describe("LiveClock", () => {
  it("gives now minus the delay with no samples", () => {
    const c = new LiveClock();
    expect(c.tick(1000, 0.5, null, false)).toBe(999.5);
  });

  it("subtracts the buffer behind", () => {
    const c = new LiveClock();
    expect(c.tick(1000, 0.5, 8, false)).toBe(991.5);
  });

  it("stands still while held", () => {
    const c = new LiveClock();
    const first = c.tick(1000, 0.5, null, false);
    expect(c.tick(1010, 0.5, null, true)).toBe(first);
  });

  it("starts again after a reset", () => {
    const c = new LiveClock();
    c.tick(1000, 0.5, null, false);
    c.reset();
    expect(c.tick(2000, 0.5, null, false)).toBe(1999.5);
  });
});
