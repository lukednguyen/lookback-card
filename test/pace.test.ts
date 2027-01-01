import { describe, expect, it } from "vitest";
import {
  catchUp,
  decayedTarget,
  holdEnds,
  isSafari,
  Pace,
  raisedTarget,
  targetFor,
} from "../src/live/pace";

const SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

describe("targets", () => {
  it("is 1.5 s on HD and 2 s on SD", () => {
    expect(targetFor(false)).toBe(1.5);
    expect(targetFor(true)).toBe(2);
  });

  it("rises by 0.5 s per stall, up to 4 s", () => {
    expect(raisedTarget(1.5)).toBe(2);
    expect(raisedTarget(3.8)).toBe(4);
    expect(raisedTarget(4)).toBe(4);
  });

  it("falls by 0.5 s after 180 s without a stall, not below 1.5 s", () => {
    expect(decayedTarget(2, 0, 180_000)).toEqual({ tgt: 2, since: 0 });
    expect(decayedTarget(2, 0, 180_001)).toEqual({ tgt: 1.5, since: 180_001 });
    expect(decayedTarget(1.5, 0, 500_000)).toEqual({ tgt: 1.5, since: 0 });
  });
});

describe("holdEnds", () => {
  it("ends when the buffer ahead reaches the target", () => {
    expect(holdEnds(1.5, 1.5, 0, 3000)).toBe(true);
    expect(holdEnds(1.49, 1.5, 0, 3000)).toBe(false);
  });

  it("ends after the maximum time, and not at it", () => {
    expect(holdEnds(0, 1.5, 3000, 3000)).toBe(false);
    expect(holdEnds(0, 1.5, 3001, 3000)).toBe(true);
  });
});

describe("catchUp", () => {
  it("seeks to end minus target above target + 4 s", () => {
    expect(catchUp(5.6, 1.5, false, 0, 0)).toEqual({ seek: true });
    expect(catchUp(5.5, 1.5, false, 0, 0)).not.toEqual({ seek: true });
  });

  it("slows below half the target", () => {
    expect(catchUp(0.74, 1.5, false, 0, 0)).toEqual({
      seek: false,
      rate: 0.95,
    });
    expect(catchUp(0.75, 1.5, false, 0, 0)).toEqual({ seek: false, rate: 1 });
  });

  it("speeds up above target + 0.8 s", () => {
    expect(catchUp(2.31, 1.5, false, 0, 0)).toEqual({
      seek: false,
      rate: 1.05,
    });
    expect(catchUp(2.3, 1.5, false, 0, 0)).toEqual({ seek: false });
  });

  it("returns to rate 1 below target + 0.2 s", () => {
    expect(catchUp(1.69, 1.5, false, 0, 0)).toEqual({ seek: false, rate: 1 });
    expect(catchUp(1.7, 1.5, false, 0, 0)).toEqual({ seek: false });
  });

  it("on Safari never changes the rate", () => {
    expect(catchUp(0.1, 1.5, true, 0, 0)).toEqual({ seek: false });
    expect(catchUp(3, 1.5, true, 0, 0)).toEqual({ seek: false });
  });

  it("on Safari seeks at most once per 10 s", () => {
    expect(catchUp(6, 1.5, true, 10_001, 0)).toEqual({ seek: true });
    expect(catchUp(6, 1.5, true, 10_000, 0)).toEqual({ seek: false });
    expect(catchUp(6, 1.5, true, 9_999, 0)).toEqual({ seek: false });
  });

  it("not on Safari the seek has no 10 s limit", () => {
    expect(catchUp(6, 1.5, false, 1, 0)).toEqual({ seek: true });
  });
});

describe("isSafari", () => {
  it("is true for iOS and Safari, false for Chrome", () => {
    expect(isSafari(SAFARI_UA)).toBe(true);
    expect(isSafari(CHROME_UA)).toBe(false);
  });
});

describe("Pace", () => {
  it("holds at the start until the target is buffered", () => {
    const p = new Pace(false, 0, false);
    expect(p.tick(100, { end: 1, currentTime: 0.5, rate: 1 }).hold).toBe(true);
    const s = p.tick(200, { end: 3, currentTime: 0.5, rate: 1 });
    expect(s.hold).toBe(false);
    expect(s.play).toBe(true);
  });

  it("holds at the start at most 3 s", () => {
    const p = new Pace(false, 0, false);
    expect(p.tick(3000, { end: 0.5, currentTime: 0, rate: 1 }).hold).toBe(true);
    expect(p.tick(3001, { end: 0.5, currentTime: 0, rate: 1 }).play).toBe(true);
  });

  it("starts with the SD target on sub streams", () => {
    expect(new Pace(true, 0, false).target).toBe(2);
  });

  it("a stall raises the target and holds for up to 4 s", () => {
    const p = new Pace(false, 0, false);
    p.tick(10_000, { end: 9, currentTime: 8.9, rate: 1 });
    p.stall(10_000);
    expect(p.target).toBe(2);
    expect(p.tick(12_000, { end: 10, currentTime: 9.9, rate: 1 }).hold).toBe(
      true,
    );
    expect(p.tick(14_001, { end: 10, currentTime: 9.9, rate: 1 }).hold).toBe(
      false,
    );
  });

  it("reconnects after the gap is over 10 s for more than 3 s", () => {
    const p = new Pace(false, 0, false);
    p.tick(0, { end: 1, currentTime: 0.9, rate: 1 });
    // The tick that ends the start hold does not count; the gap clock starts on the next tick.
    p.tick(100, { end: 20, currentTime: 1, rate: 1 });
    expect(p.tick(1000, { end: 20, currentTime: 1, rate: 1 }).reconnect).toBe(
      false,
    );
    expect(p.tick(4001, { end: 20, currentTime: 1, rate: 1 }).reconnect).toBe(
      true,
    );
  });

  it("does not reconnect at a gap of exactly 10 s", () => {
    const p = new Pace(false, 0, false);
    p.tick(0, { end: 1, currentTime: 0.9, rate: 1 });
    expect(p.tick(10_000, { end: 11, currentTime: 1, rate: 1 }).reconnect).toBe(
      false,
    );
    expect(p.tick(20_000, { end: 11, currentTime: 1, rate: 1 }).reconnect).toBe(
      false,
    );
  });

  it("does not ask for play while the start hold runs", () => {
    const p = new Pace(false, 0, false);
    for (let t = 0; t < 3000; t += 250) {
      expect(p.tick(t, { end: 0.5, currentTime: 0.4, rate: 1 }).play).toBe(
        false,
      );
    }
  });

  it("asks for play once, when the hold ends, and never again", () => {
    const p = new Pace(false, 0, false);
    p.tick(0, { end: 0.5, currentTime: 0.4, rate: 1 });
    expect(p.tick(100, { end: 3, currentTime: 0.5, rate: 1 }).play).toBe(true);
    expect(p.tick(200, { end: 3, currentTime: 0.5, rate: 1 }).play).toBe(false);
    expect(p.tick(300, { end: 3, currentTime: 0.5, rate: 1 }).hold).toBe(false);
  });

  it("after the hold, the catch-up decision comes from the gap", () => {
    const p = new Pace(false, 0, false);
    p.tick(0, { end: 3, currentTime: 0.5, rate: 1 });
    const s = p.tick(100, { end: 8, currentTime: 0.5, rate: 1 });
    expect(s.catchUp).toEqual({ seek: true });
  });
});
