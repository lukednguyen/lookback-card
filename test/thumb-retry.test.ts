import { describe, expect, it } from "vitest";
import { retryDelayMs } from "../src/ui/thumb-retry";

describe("picture retry waits", () => {
  it("waits 2 s, 5 s, 15 s, then 60 s every time", () => {
    const waits = [1, 2, 3, 4, 5, 9].map((n) => retryDelayMs(n));
    expect(waits).toEqual([2_000, 5_000, 15_000, 60_000, 60_000, 60_000]);
  });

  it("treats a count below 1 as the first failure", () => {
    expect(retryDelayMs(0)).toBe(2_000);
  });
});
