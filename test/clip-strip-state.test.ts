import { describe, expect, it } from "vitest";
import { inLoaded, outsideWindow, windowMoved } from "../src/clip/range";

describe("windowMoved", () => {
  it("is false for the same window and true when either edge moved", () => {
    expect(windowMoved([10, 190], [10, 190])).toBe(false);
    expect(windowMoved([10, 190], [7, 187])).toBe(true);
    expect(windowMoved([10, 190], [10, 191])).toBe(true);
  });
});

describe("outsideWindow", () => {
  it("is true only when the range misses the window", () => {
    expect(outsideWindow([100, 280], 120, 150)).toBe(false);
    expect(outsideWindow([100, 280], 90, 99)).toBe(true);
    expect(outsideWindow([100, 280], 281, 300)).toBe(true);
  });
});

describe("inLoaded", () => {
  it("needs the whole range inside the loaded span", () => {
    expect(inLoaded(null, 10, 20)).toBe(false);
    expect(inLoaded([0, 100], 10, 100)).toBe(true);
    expect(inLoaded([0, 100], 10, 101)).toBe(false);
    expect(inLoaded([50, 100], 10, 60)).toBe(false);
  });
});
