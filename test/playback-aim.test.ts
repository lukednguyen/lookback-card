import { describe, expect, it, vi } from "vitest";
import type { Camera } from "../src/config";
import { Playback, type PlaybackHost } from "../src/playback";

const cam: Camera = {
  camera: "front",
  entity: "camera.front",
  sub: "front_sub",
  delay: 0.5,
  recDelay: 0.5,
};

function setup(): {
  pb: Playback;
  changed: ReturnType<typeof vi.fn>;
  clock: ReturnType<typeof vi.fn>;
} {
  const changed = vi.fn();
  const clock = vi.fn();
  const host: PlaybackHost = {
    video: () => ({}) as HTMLVideoElement,
    hass: () => undefined,
    startLive: vi.fn(),
    stopLive: vi.fn(),
    changed,
    clock,
    flash: vi.fn(),
    liveBehind: () => null,
    livePaused: () => false,
  };
  const pb = new Playback(host);
  pb.setCamera("inst", cam);
  return { pb, changed, clock };
}

describe("live drag aims without moving the live time", () => {
  it("the label follows the aim, the playing time does not, and the dot changes once each way", () => {
    const { pb, changed, clock } = setup();
    const live = pb.playTime;
    pb.scrubStart();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(pb.aiming).toBe(true);
    pb.scrub(live - 600);
    pb.scrub(live - 500);
    expect(pb.time).toBe(live - 500);
    expect(pb.playTime).toBe(live);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(clock).toHaveBeenCalledTimes(2);
    pb.seek(Date.now() / 1000);
    expect(pb.aiming).toBe(false);
    expect(pb.time).toBe(pb.playTime);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
