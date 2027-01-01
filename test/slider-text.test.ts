import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SliderText } from "../src/ui/slider-text";

function fakeEl() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (k: string, v: string) => attrs.set(k, v),
  };
}

const values = (now: number, text: string) => ({
  min: 0,
  max: 100,
  now,
  text,
});

describe("SliderText", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes the ARIA values", () => {
    const el = fakeEl();
    new SliderText().write(
      el as unknown as Element,
      values(42.7, "12:00:00"),
      true,
    );
    expect(el.attrs.get("aria-valuenow")).toBe("42");
    expect(el.attrs.get("aria-valuemax")).toBe("100");
    expect(el.attrs.get("aria-valuetext")).toBe("12:00:00");
  });

  it("holds a write that comes within a second and writes the latest values", () => {
    const el = fakeEl();
    const text = new SliderText();
    text.write(el as unknown as Element, values(1, "a"), true);
    text.write(el as unknown as Element, values(2, "b"));
    text.write(el as unknown as Element, values(3, "c"));
    expect(el.attrs.get("aria-valuetext")).toBe("a");
    vi.advanceTimersByTime(1000);
    expect(el.attrs.get("aria-valuetext")).toBe("c");
    expect(el.attrs.get("aria-valuenow")).toBe("3");
  });

  it("stop drops a held write", () => {
    const el = fakeEl();
    const text = new SliderText();
    text.write(el as unknown as Element, values(1, "a"), true);
    text.write(el as unknown as Element, values(2, "b"));
    text.stop();
    vi.advanceTimersByTime(2000);
    expect(el.attrs.get("aria-valuetext")).toBe("a");
  });
});
