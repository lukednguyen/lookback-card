import { describe, expect, it } from "vitest";
import { placeMenu } from "../src/ui/menu-place";

const menu = { width: 260, height: 200 };
const wide = { width: 1000, height: 800 };

describe("placeMenu", () => {
  it("opens down, 8 px under the button, when it fits", () => {
    const p = placeMenu({
      button: { left: 300, top: 400, bottom: 432 },
      menu,
      viewport: wide,
      fullscreen: false,
    });
    expect(p.top).toBe(440);
    expect(p.bottom).toBeNull();
    expect(p.left).toBe(300);
  });

  it("opens up when the space below is too short", () => {
    const p = placeMenu({
      button: { left: 300, top: 700, bottom: 732 },
      menu,
      viewport: wide,
      fullscreen: false,
    });
    expect(p.top).toBeNull();
    expect(p.bottom).toBe(800 - 700 + 8);
  });

  it("uses the larger side with scroll when neither side fits", () => {
    const p = placeMenu({
      button: { left: 300, top: 300, bottom: 332 },
      menu,
      viewport: { width: 1000, height: 480 },
      fullscreen: false,
    });
    // Below is 132 px, above is 284 px: the menu goes up, capped at 284 px.
    expect(p.top).toBeNull();
    expect(p.maxHeight).toBe(284);
    const q = placeMenu({
      button: { left: 300, top: 100, bottom: 132 },
      menu,
      viewport: { width: 1000, height: 480 },
      fullscreen: false,
    });
    expect(q.top).toBe(140);
    expect(q.maxHeight).toBe(480 - 132 - 16);
  });

  it("clamps the left edge to 8 px from the viewport edges", () => {
    const left = placeMenu({
      button: { left: 2, top: 400, bottom: 432 },
      menu,
      viewport: wide,
      fullscreen: false,
    });
    expect(left.left).toBe(8);
    const right = placeMenu({
      button: { left: 990, top: 400, bottom: 432 },
      menu,
      viewport: wide,
      fullscreen: false,
    });
    expect(right.left).toBe(1000 - 260 - 8);
  });

  it("opens up in fullscreen even when down would fit", () => {
    const p = placeMenu({
      button: { left: 300, top: 100, bottom: 132 },
      menu,
      viewport: wide,
      fullscreen: true,
    });
    expect(p.top).toBeNull();
    expect(p.bottom).toBe(800 - 100 + 8);
  });
});
