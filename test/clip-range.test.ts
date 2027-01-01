import { describe, expect, it } from "vitest";
import {
  coverage,
  dragEnd,
  dragStart,
  initialRange,
  realGaps,
  stripWindow,
} from "../src/clip/range";

const bounds = { lo: 0, hi: 5000 };

describe("initialRange", () => {
  it("takes 30 s from the playhead when no event is under it", () => {
    expect(initialRange(1000, bounds, null)).toEqual([1000, 1030]);
  });

  it("keeps a 5 s clip inside the last recorded second", () => {
    expect(initialRange(4999, bounds, null)).toEqual([4995, 5000]);
  });

  it("starts at the first recorded second", () => {
    expect(initialRange(3, { lo: 10, hi: 5000 }, null)).toEqual([10, 40]);
  });

  it("uses the event span when it is 5 to 300 s", () => {
    expect(initialRange(0, bounds, { start: 100, end: 300 })).toEqual([
      100, 300,
    ]);
  });

  it("cuts an event longer than 300 s to 300 s", () => {
    expect(initialRange(0, bounds, { start: 100, end: 1000 })).toEqual([
      100, 400,
    ]);
  });

  it("grows an event shorter than 5 s to 5 s", () => {
    expect(initialRange(0, bounds, { start: 100, end: 102 })).toEqual([
      100, 105,
    ]);
  });

  it("ends a running event at the upper bound", () => {
    expect(initialRange(0, bounds, { start: 4900, end: null })).toEqual([
      4900, 5000,
    ]);
  });
});

describe("dragStart and dragEnd", () => {
  it("keeps the start 5 to 300 s before the end", () => {
    expect(dragStart(99, 100, 0)).toBe(95);
    expect(dragStart(-500, 100, 0)).toBe(0);
    expect(dragStart(0, 400, 0)).toBe(100);
  });

  it("keeps the end 5 to 300 s after the start", () => {
    expect(dragEnd(101, 100, 1000)).toBe(105);
    expect(dragEnd(2000, 100, 1000)).toBe(400);
    expect(dragEnd(350, 100, 1000)).toBe(350);
  });
});

describe("stripWindow and coverage", () => {
  it("shows 180 s at least and 450 s at most around the range", () => {
    expect(stripWindow(100, 110)).toEqual([15, 195]);
    expect(stripWindow(0, 300)).toEqual([-75, 375]);
  });

  it("tells none, partial and full recording apart", () => {
    const segs: [number, number][] = [
      [0, 50],
      [60, 100],
    ];
    expect(coverage(segs, 200, 300)).toBe("none");
    expect(coverage(segs, 0, 100)).toBe("partial");
    expect(coverage([[0, 200]], 0, 100)).toBe("full");
  });

  it("does not call a 30 s window of 0.04 s file gaps partial", () => {
    const segs: [number, number][] = [];
    for (let i = 0; i < 30; i++) segs.push([i * 10, i * 10 + 9.96]);
    expect(coverage(segs, 0, 300)).toBe("full");
  });

  it("finds real gaps of 2 s or more, edges included", () => {
    expect(realGaps([[10, 20]], 0, 30)).toEqual([
      [0, 10],
      [20, 30],
    ]);
    expect(
      realGaps(
        [
          [0, 10],
          [11, 20],
        ],
        0,
        20,
      ),
    ).toEqual([]);
    expect(
      realGaps(
        [
          [0, 10],
          [12, 20],
        ],
        0,
        20,
      ),
    ).toEqual([[10, 12]]);
  });
});
