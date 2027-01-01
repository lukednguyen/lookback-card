import { describe, expect, it } from "vitest";
import { type CardConfig, normalizeConfig } from "../src/config";

const type = "custom:lookback-card";

describe("normalizeConfig", () => {
  it("reads the single form with its own entity, name and sub", () => {
    const s = normalizeConfig({
      type,
      camera: "front_door",
      entity: "camera.yard",
      name: "Front door",
      sub: "front_low",
    });
    expect(s.cameras).toEqual([
      {
        camera: "front_door",
        entity: "camera.yard",
        name: "Front door",
        sub: "front_low",
        delay: 0.5,
        recDelay: 0.5,
      },
    ]);
  });

  it("reads the list form in order and ignores a top-level camera", () => {
    const config: CardConfig = {
      type,
      camera: "ignored",
      cameras: [{ camera: "front_door" }, { camera: "back_yard" }],
    };
    const s = normalizeConfig(config);
    expect(s.cameras.map((c) => c.camera)).toEqual(["front_door", "back_yard"]);
  });

  it("fills the defaults: instance, entity, sub, thumbnail interval", () => {
    const s = normalizeConfig({ type, camera: "back_yard" });
    expect(s).toEqual({
      instanceId: "frigate",
      thumbInterval: 8,
      debug: false,
      cameras: [
        {
          camera: "back_yard",
          entity: "camera.back_yard",
          name: undefined,
          sub: "back_yard_sub",
          delay: 0.5,
          recDelay: 0.5,
        },
      ],
    });
  });

  it("takes instance_id and thumb_interval, with the thumbnail minimum of 5 s", () => {
    const s = normalizeConfig({
      type,
      camera: "front_door",
      instance_id: "garage",
      thumb_interval: 2,
    });
    expect(s.instanceId).toBe("garage");
    expect(s.thumbInterval).toBe(5);
    expect(
      normalizeConfig({ type, camera: "front_door", thumb_interval: 15 })
        .thumbInterval,
    ).toBe(15);
  });

  it("turns the timing readout on only for debug: true", () => {
    expect(normalizeConfig({ type, camera: "front_door" }).debug).toBe(false);
    expect(
      normalizeConfig({ type, camera: "front_door", debug: true }).debug,
    ).toBe(true);
  });

  it("accepts sub_stream as an alias of sub, and sub wins when both are set", () => {
    const alias = normalizeConfig({
      type,
      camera: "front_door",
      sub_stream: "fd_sd",
    });
    expect(alias.cameras[0]?.sub).toBe("fd_sd");
    const both = normalizeConfig({
      type,
      camera: "front_door",
      sub: "fd_a",
      sub_stream: "fd_b",
    });
    expect(both.cameras[0]?.sub).toBe("fd_a");
  });

  it("reads delay and rec_delay: camera, then card; recDelay falls back to delay", () => {
    const s = normalizeConfig({
      type,
      delay: 2,
      cameras: [
        { camera: "front_door", rec_delay: 1 },
        { camera: "back_yard", delay: 4, rec_delay: Number.NaN },
        { camera: "side" },
      ],
    });
    expect(s.cameras.map((c) => [c.delay, c.recDelay])).toEqual([
      [2, 1],
      [4, 4],
      [2, 2],
    ]);
  });

  it("ignores keys this card does not use", () => {
    const s = normalizeConfig({ type, camera: "front_door", debug: true });
    expect(s.cameras.map((c) => c.camera)).toEqual(["front_door"]);
  });

  it("throws without a camera", () => {
    const message = "lookback-card: camera is required";
    expect(() => normalizeConfig({ type })).toThrow(message);
    expect(() => normalizeConfig({ type, cameras: [] })).toThrow(message);
    expect(() =>
      normalizeConfig({ type, cameras: [{ entity: "camera.x" }] }),
    ).toThrow(message);
  });
});

describe("normalizeConfig errors", () => {
  it("names the config when setConfig gets null", () => {
    expect(() => normalizeConfig(null as unknown as CardConfig)).toThrow(
      "lookback-card: config must be an object",
    );
  });

  it("rejects a thumb_interval that is not a number", () => {
    const message = "lookback-card: thumb_interval must be a number of seconds";
    expect(() =>
      normalizeConfig({ type, camera: "front_door", thumb_interval: "x" }),
    ).toThrow(message);
    expect(() =>
      normalizeConfig({ type, camera: "front_door", thumb_interval: "30s" }),
    ).toThrow(message);
    expect(() =>
      normalizeConfig({ type, camera: "front_door", thumb_interval: "" }),
    ).toThrow(message);
  });

  it("accepts a numeric string for thumb_interval", () => {
    expect(
      normalizeConfig({ type, camera: "front_door", thumb_interval: "12" })
        .thumbInterval,
    ).toBe(12);
  });

  it("rejects a camera listed twice and names it", () => {
    expect(() =>
      normalizeConfig({
        type,
        cameras: [{ camera: "front_door" }, { camera: "front_door" }],
      }),
    ).toThrow("lookback-card: camera front_door is listed twice");
  });

  it("still accepts unknown keys", () => {
    expect(
      normalizeConfig({ type, camera: "front_door", whatever: 1 }).cameras,
    ).toHaveLength(1);
  });
});
