import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readAutoQuality, writeAutoQuality } from "../src/storage";

const KEY = "lookback-card.auto-quality";
const HOUR = 60 * 60 * 1000;
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("auto quality memory", () => {
  it("reads back what was written", () => {
    writeAutoQuality("sd");
    expect(readAutoQuality()).toBe("sd");
    writeAutoQuality("hd");
    expect(readAutoQuality()).toBe("hd");
  });

  it("is null when missing", () => {
    expect(readAutoQuality()).toBeNull();
  });

  it("is null after 12 h", () => {
    writeAutoQuality("sd");
    vi.setSystemTime(Date.now() + 12 * HOUR);
    expect(readAutoQuality()).toBeNull();
  });

  it("is kept just under 12 h", () => {
    writeAutoQuality("sd");
    vi.setSystemTime(Date.now() + 12 * HOUR - 1000);
    expect(readAutoQuality()).toBe("sd");
  });

  it("is null for broken or unknown values", () => {
    for (const bad of [
      "not json",
      "null",
      "42",
      '{"quality":"auto","at":1}',
      '{"quality":"sd"}',
      '{"quality":"sd","at":"x"}',
      `{"quality":"sd","at":${Date.now() + HOUR}}`,
    ]) {
      store.set(KEY, bad);
      expect(readAutoQuality()).toBeNull();
    }
  });

  it("is null when storage throws", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("off");
      },
    });
    expect(readAutoQuality()).toBeNull();
  });
});
