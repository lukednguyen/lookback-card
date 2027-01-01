import { describe, expect, it } from "vitest";
import { normalizeSuspect } from "../src/config";

const base = { type: "custom:lookback-card", camera: "front_door" };

describe("suspect config", () => {
  it("is off when not set", () => {
    expect(normalizeSuspect(base)).toBeNull();
  });

  it("is off when a zone is missing", () => {
    const cfg = { ...base, suspect: { from_zone: "_lan_can" } };
    expect(normalizeSuspect(cfg)).toBeNull();
  });

  it("reads both zones, since and the label with its default", () => {
    const cfg = {
      ...base,
      suspect: {
        from_zone: "_lan_can",
        without_zone: "_cua",
        since: 1798168800,
      },
    };
    expect(normalizeSuspect(cfg)).toEqual({
      fromZone: "_lan_can",
      withoutZone: "_cua",
      since: 1798168800,
      label: "Nghi trèo vào",
    });
    const named = { ...cfg, suspect: { ...cfg.suspect, label: "Khách lạ" } };
    expect(normalizeSuspect(named)?.label).toBe("Khách lạ");
  });
});
