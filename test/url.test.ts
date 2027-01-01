import { describe, expect, it } from "vitest";
import { readLink, stripLink } from "../src/url";

const NOW = 1_800_000_000;
const CAMS = ["front_door", "back_yard"];

describe("readLink", () => {
  it("reads a known camera and a time in range", () => {
    expect(readLink(`?cam=back_yard&t=${NOW - 60}`, CAMS, NOW)).toEqual({
      camera: "back_yard",
      t: NOW - 60,
    });
  });

  it("refuses an unknown camera", () => {
    expect(readLink(`?cam=garage&t=${NOW}`, CAMS, NOW)).toBeNull();
    expect(readLink("?t=" + NOW, CAMS, NOW)).toBeNull();
  });

  it("keeps a known camera without a valid time, with no time", () => {
    expect(readLink("?cam=front_door", CAMS, NOW)).toEqual({
      camera: "front_door",
      t: null,
    });
    expect(readLink("?cam=front_door&t=abc", CAMS, NOW)).toEqual({
      camera: "front_door",
      t: null,
    });
    expect(readLink(`?cam=front_door&t=${NOW + 61}`, CAMS, NOW)).toEqual({
      camera: "front_door",
      t: null,
    });
    expect(readLink(`?cam=front_door&t=${NOW - 604801}`, CAMS, NOW)).toEqual({
      camera: "front_door",
      t: null,
    });
    expect(readLink("?cam=front_door&t=0", CAMS, NOW)).toEqual({
      camera: "front_door",
      t: null,
    });
  });

  it("accepts a time 60 s ahead and 7 days back", () => {
    expect(readLink(`?cam=front_door&t=${NOW + 60}`, CAMS, NOW)).not.toBeNull();
    expect(
      readLink(`?cam=front_door&t=${NOW - 604800}`, CAMS, NOW),
    ).not.toBeNull();
  });
});

describe("stripLink", () => {
  it("removes cam and t and keeps the other parameters", () => {
    expect(stripLink("?cam=front_door&t=1800000000&view=kiosk")).toBe(
      "?view=kiosk",
    );
  });

  it("returns an empty search when nothing else is left", () => {
    expect(stripLink("?cam=front_door&t=1800000000")).toBe("");
  });
});
