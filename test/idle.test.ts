import { describe, expect, it } from "vitest";
import { type IdleState, shouldHide } from "../src/ui/idle";

const base: IdleState = {
  now: 10_000,
  activeAt: 10_000,
  pointer: "mouse",
  leftAt: null,
  fullscreen: false,
  blocked: false,
};

describe("auto-hide timing", () => {
  it("hides a mouse after 3 s without activity, not before", () => {
    expect(shouldHide({ ...base, now: 12_999, activeAt: 10_000 })).toBe(false);
    expect(shouldHide({ ...base, now: 13_000, activeAt: 10_000 })).toBe(true);
  });

  it("hides a touch after 5 s without activity, not before", () => {
    const touch = { ...base, pointer: "touch" as const };
    expect(shouldHide({ ...touch, now: 14_999, activeAt: 10_000 })).toBe(false);
    expect(shouldHide({ ...touch, now: 15_000, activeAt: 10_000 })).toBe(true);
  });

  it("hides 1 s after the mouse leaves the picture", () => {
    const left = { ...base, activeAt: 9_000, leftAt: 10_000 };
    expect(shouldHide({ ...left, now: 10_999 })).toBe(false);
    expect(shouldHide({ ...left, now: 11_000 })).toBe(true);
  });

  it("resting mouse on the picture hides after 3 s, not before", () => {
    const resting = { ...base, fullscreen: false, leftAt: null };
    expect(shouldHide({ ...resting, now: 12_999, activeAt: 10_000 })).toBe(
      false,
    );
    expect(shouldHide({ ...resting, now: 13_000, activeAt: 10_000 })).toBe(
      true,
    );
  });

  it("uses the 3 s rule for a resting mouse in fullscreen", () => {
    const full = { ...base, fullscreen: true };
    expect(shouldHide({ ...full, now: 12_999, activeAt: 10_000 })).toBe(false);
    expect(shouldHide({ ...full, now: 13_000, activeAt: 10_000 })).toBe(true);
  });

  it("ignores a leave in fullscreen", () => {
    const full = { ...base, fullscreen: true, leftAt: 10_000 };
    expect(shouldHide({ ...full, now: 10_500, activeAt: 10_000 })).toBe(false);
    expect(shouldHide({ ...full, now: 13_000, activeAt: 10_000 })).toBe(true);
  });

  it("never hides while blocked by a menu, dialog, pause or tap wait", () => {
    expect(
      shouldHide({ ...base, blocked: true, activeAt: 0, now: 60_000 }),
    ).toBe(false);
  });
});
