import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineEvent } from "../src/live/engine";
import { FrameMonitor } from "../src/live/frames";

// A fake video: frame callbacks are driven by the test, and currentTime is set by the test.
function fakeVideo(): {
  video: HTMLVideoElement;
  frame: () => void;
  setTime: (t: number) => void;
} {
  let cb: ((now: number, meta?: { mediaTime: number }) => void) | null = null;
  const v = {
    paused: true,
    currentTime: 0,
    requestVideoFrameCallback(f: typeof cb) {
      cb = f;
      return 1;
    },
    cancelVideoFrameCallback() {},
    addEventListener() {},
    removeEventListener() {},
  };
  return {
    video: v as unknown as HTMLVideoElement,
    frame: () => cb?.(1000, { mediaTime: v.currentTime }),
    setTime: (t) => {
      v.currentTime = t;
    },
  };
}

describe("FrameMonitor presented signal", () => {
  let events: EngineEvent[];
  beforeEach(() => {
    vi.useFakeTimers();
    events = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports a presented frame while paused, before any firstframe", () => {
    const f = fakeVideo();
    const m = new FrameMonitor(f.video, (e) => events.push(e), false);
    m.start();
    f.frame();
    expect(events).toEqual([{ type: "presented" }]);
    m.stop();
  });

  it("reports presented once, and firstframe only while playing", () => {
    const f = fakeVideo();
    const m = new FrameMonitor(f.video, (e) => events.push(e), false);
    m.start();
    f.frame();
    f.frame();
    expect(events.filter((e) => e.type === "presented")).toHaveLength(1);
    expect(events.some((e) => e.type === "firstframe")).toBe(false);
    m.stop();
  });

  it("reports presented when currentTime moves, without frame callbacks", () => {
    const f = fakeVideo();
    const m = new FrameMonitor(f.video, (e) => events.push(e), false);
    m.start();
    vi.advanceTimersByTime(250);
    expect(events).toEqual([]);
    f.setTime(0.3);
    vi.advanceTimersByTime(250);
    expect(events).toEqual([{ type: "presented" }]);
    m.stop();
  });
});
