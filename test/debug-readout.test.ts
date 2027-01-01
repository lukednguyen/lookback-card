import { describe, expect, it } from "vitest";
import { type DebugValues, debugLines } from "../src/debug/readout";

const nulls: DebugValues = {
  mode: "live",
  engine: "mse",
  now: 1000,
  label: 999.5,
  floor: null,
  ahead: null,
  lag: null,
  target: null,
  rate: null,
  wanted: null,
  currentTime: null,
  mediaTime: null,
  startBefore: null,
  startAfter: null,
  lengthDiff: null,
  reseeks: null,
};

describe("debugLines", () => {
  it("shows a dash for every value that is null", () => {
    const lines = debugLines(nulls);
    expect(lines).toContain("floor -");
    expect(lines).toContain("wanted -");
    expect(lines).toContain("reseeks -");
  });

  it("shows numbers with two decimals", () => {
    expect(debugLines({ ...nulls, lag: 1.234 })).toContain("lag 1.23");
  });

  it("shows the buffer target and the playback rate", () => {
    const lines = debugLines({ ...nulls, target: 1.5, rate: 1.05 });
    expect(lines).toContain("target 1.50");
    expect(lines).toContain("rate 1.05");
  });

  it("ends with the card version", () => {
    expect(debugLines(nulls).at(-1)).toMatch(/^version \d+\.\d+\.\d+$/);
  });

  it("never contains a URL or an address", () => {
    for (const line of debugLines(nulls)) expect(line).not.toContain("://");
  });
});
