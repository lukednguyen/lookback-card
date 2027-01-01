import { describe, expect, it } from "vitest";
import { dayStart, listDay } from "../src/recordings/pieces";

const DAY = 86400;
const base = dayStart(1_800_000_000);

describe("listDay", () => {
  it("takes the day of the first time", () => {
    expect(listDay(0, base + 100, true, 0, 0)).toBe(base);
  });

  it("follows a played recording to its day", () => {
    expect(listDay(base, base + DAY + 5, false, base, base)).toBe(base + DAY);
  });

  it("stays on the picked day while going live", () => {
    expect(listDay(base, base + DAY + 5, true, 0, 0)).toBe(base);
  });

  it("keeps an older day at midnight while live", () => {
    expect(listDay(base, base + DAY, true, base - DAY, base)).toBe(base);
  });

  it("moves a live list that showed today on to the new today at midnight", () => {
    expect(listDay(base, base + DAY, true, base, base + DAY)).toBe(base + DAY);
  });

  it("does not move the list when today has not changed", () => {
    expect(listDay(base, base, true, base, base)).toBe(base);
  });
});
