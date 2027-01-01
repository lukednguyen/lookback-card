import { describe, expect, it } from "vitest";
import { caption, fileName } from "../src/ui/photo";

// Local time, so the expected text does not depend on the test machine's zone.
const at = new Date(2026, 11, 29, 9, 5, 7).getTime() / 1000;

describe("fileName", () => {
  it("uses the camera and the local time with zero-padded fields", () => {
    expect(fileName("front_door", at, "jpg")).toBe(
      "front_door_2026-12-29_09-05-07.jpg",
    );
  });
});

describe("caption", () => {
  it("shows only the local time as hh:mm:ss", () => {
    expect(caption(at)).toBe("09:05:07");
  });
});
