import { describe, expect, it } from "vitest";
import { Stable, sameData } from "../src/keep";

describe("sameData", () => {
  it("compares arrays, sets and plain objects by content", () => {
    expect(sameData([{ a: 1, b: [2] }], [{ a: 1, b: [2] }])).toBe(true);
    expect(sameData(new Set(["x", "y"]), new Set(["y", "x"]))).toBe(true);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameData([1, 2], [2, 1])).toBe(false);
    expect(sameData(new Set(["x"]), new Set(["y"]))).toBe(false);
  });

  it("treats different functions as different", () => {
    expect(
      sameData(
        () => 1,
        () => 1,
      ),
    ).toBe(false);
  });
});

describe("Stable", () => {
  it("gives back the previous reference while the content is the same", () => {
    const memo = new Stable();
    const first = memo.keep("days", [1, 2]);
    const second = memo.keep("days", [1, 2]);
    expect(second).toBe(first);
  });

  it("gives back the new value once the content changes", () => {
    const memo = new Stable();
    memo.keep("days", [1]);
    const next = [1, 2];
    expect(memo.keep("days", next)).toBe(next);
  });

  it("keeps each key apart", () => {
    const memo = new Stable();
    const a = memo.keep("a", [1]);
    expect(memo.keep("b", [1])).not.toBe(a);
  });
});
