import { describe, expect, it } from "vitest";
import {
  centreAt,
  clampPan,
  clampScale,
  doubleTapTo,
  indicator,
  isDoubleTap,
  panBy,
  pinchTo,
  pointPercent,
  RESET,
  scaleLabel,
  startPinch,
  zoomAt,
} from "../src/zoom/math";

const RECT = { left: 100, top: 50, width: 400, height: 225 };

describe("scale and pan limits", () => {
  it("keeps the scale between 1 and 5", () => {
    expect(clampScale(0.4)).toBe(1);
    expect(clampScale(3)).toBe(3);
    expect(clampScale(9)).toBe(5);
  });

  it("keeps the picture covering the frame", () => {
    expect(clampPan(50, 2)).toBe(0);
    expect(clampPan(-300, 2)).toBe(-100);
    expect(clampPan(-10, 1)).toBe(0);
  });
});

describe("zoom about a point", () => {
  it("keeps the point under the finger", () => {
    const z = zoomAt(RESET, 2.5, 50, 50);
    expect(z.s).toBe(2.5);
    // Picture point 50 is still drawn at 50.
    expect(50 * z.s + z.x).toBe(50);
  });

  it("clamps the zoom to 5x", () => {
    expect(zoomAt(RESET, 20, 50, 50).s).toBe(5);
  });

  it("pans by a delta within the limits", () => {
    const z = panBy({ s: 2, x: -40, y: 0 }, 100, -30);
    expect(z).toEqual({ s: 2, x: 0, y: -30 });
  });

  it("scales a pinch from the distance at its start", () => {
    const p = startPinch(RESET, 100, 50, 50);
    expect(pinchTo(p, 200, 50, 50).s).toBe(2);
    expect(pinchTo(p, 1000, 50, 50).s).toBe(5);
    expect(pinchTo(p, 10, 50, 50).s).toBe(1);
  });

  it("double tap goes to 2.5x at the point, and back to 1x", () => {
    expect(doubleTapTo(RESET, 50, 50).s).toBe(2.5);
    expect(doubleTapTo({ s: 2.5, x: -75, y: -75 }, 50, 50)).toEqual(RESET);
  });
});

describe("taps", () => {
  it("counts two close taps inside 260 ms as a double tap", () => {
    const prev = { x: 10, y: 10, at: 1000 };
    expect(isDoubleTap(prev, 20, 10, 1200)).toBe(true);
    expect(isDoubleTap(prev, 20, 10, 1260)).toBe(false);
    expect(isDoubleTap(prev, 60, 10, 1100)).toBe(false);
    expect(isDoubleTap(null, 20, 10, 1100)).toBe(false);
  });
});

describe("picture and minimap geometry", () => {
  it("converts a client point to percent of the picture", () => {
    expect(pointPercent(300, 162.5, RECT)).toEqual([50, 50]);
  });

  it("centres the visible part on a minimap click", () => {
    const mid = centreAt({ s: 2, x: 0, y: 0 }, 300, 162.5, RECT);
    expect(mid).toEqual({ s: 2, x: -50, y: -50 });
    expect(centreAt({ s: 2, x: 0, y: 0 }, 100, 50, RECT).x).toBe(0);
  });

  it("sizes the minimap box to the visible part", () => {
    expect(indicator({ s: 2, x: -50, y: 0 })).toEqual({
      w: 50,
      h: 50,
      l: 25,
      t: 0,
    });
  });

  it("labels the scale to one decimal", () => {
    expect(scaleLabel(2.5)).toBe("2.5x");
    expect(scaleLabel(2)).toBe("2x");
  });
});
