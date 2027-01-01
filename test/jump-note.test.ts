import { describe, expect, it } from "vitest";
import { jumpNote } from "../src/recordings/jump-note";

// Local wall times, so the test reads the same in any time zone.
const at = (h: number, m: number, s: number): number =>
  new Date(2026, 11, 30, h, m, s).getTime() / 1000;

describe("jump notice", () => {
  it("says both times, minutes only when the minutes differ", () => {
    expect(jumpNote(at(9, 12, 0), at(9, 15, 0))).toBe(
      "Không có ghi hình lúc 09:12, phát từ 09:15",
    );
  });

  it("shows seconds for both times when the minutes are equal", () => {
    expect(jumpNote(at(9, 12, 5), at(9, 12, 30))).toBe(
      "Không có ghi hình lúc 09:12:05, phát từ 09:12:30",
    );
  });

  it("is silent below 10 s and shows from 10 s", () => {
    expect(jumpNote(at(9, 12, 0), at(9, 12, 9))).toBeNull();
    expect(jumpNote(at(9, 12, 0), at(9, 12, 10))).not.toBeNull();
  });
});
