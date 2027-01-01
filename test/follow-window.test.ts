import { describe, expect, it } from "vitest";
import { followWindow } from "../src/clip/range";

describe("followWindow", () => {
  const win: [number, number] = [100, 400];

  it("leaves the window unchanged when the point is well inside", () => {
    expect(followWindow(win, 200)).toEqual(win);
  });

  it("pans left when the point is near the left edge", () => {
    expect(followWindow(win, 110)).toEqual([80, 380]);
  });

  it("pans right when the point is near the right edge", () => {
    expect(followWindow(win, 390)).toEqual([120, 420]);
  });

  it("keeps the span", () => {
    const [a, b] = followWindow(win, 10);
    expect(b - a).toBe(300);
  });
});
