import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveController } from "../src/live/controller";
import { type FakeEngine, type Harness, makeHarness } from "./fake-engine";

const SEC = 1000;
const MIN = 60 * SEC;

let h: Harness;

// Advance in 1 s steps and send a lag sample each step to the current active engine.
async function lagFor(
  engine: () => FakeEngine,
  seconds: number,
  value: number,
): Promise<void> {
  for (let i = 0; i < seconds; i++) {
    engine().emit({ type: "lag", seconds: value });
    await vi.advanceTimersByTimeAsync(SEC);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  h = makeHarness();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rule 1: make-before-break", () => {
  it("connects the new engine hidden, swaps on its first frame, stops the old one", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(6 * SEC);
    expect(h.engines.length).toBe(2);
    expect(h.engines[1]?.slot).toBe(1);
    expect(h.engine(0).stopped).toBe(false);
    h.engine(1).emit({ type: "firstframe" });
    expect(h.shown.at(-1)).toBe(1);
    expect(h.engine(0).stopped).toBe(true);
    expect(h.engine(1).stopped).toBe(false);
    c.stop();
  });

  it("stops the new engine when it has no first frame in 12 s and keeps the old one", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(6 * SEC);
    await vi.advanceTimersByTimeAsync(12 * SEC);
    expect(h.engine(1).stopped).toBe(true);
    expect(h.engine(0).stopped).toBe(false);
    c.stop();
  });
});

describe("rule 2: socket or media error", () => {
  it("reconnects after 2 s, not before", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "error", reason: "socket" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.engines.length).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.engines.length).toBe(2);
    c.stop();
  });

  it("ignores refused", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "error", reason: "refused" });
    await vi.advanceTimersByTimeAsync(5 * SEC);
    expect(h.engines.length).toBe(1);
    c.stop();
  });
});

describe("rule 3: no bytes, no picture", () => {
  it("reconnects once when no bytes arrive for 5 s", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).flowing = false;
    await vi.advanceTimersByTimeAsync(5500);
    expect(h.engines.length).toBe(2);
    h.engine(1).flowing = false;
    await vi.advanceTimersByTimeAsync(20 * SEC);
    expect(h.engines.length).toBe(2);
    c.stop();
  });

  it("shows stills after 10 s without picture and retries after 20 s", async () => {
    const c = new LiveController(h.deps);
    c.setMode("hd");
    c.start();
    await vi.advanceTimersByTimeAsync(10 * SEC);
    expect(h.stills.at(-1)).toBe(true);
    expect(h.engine(0).stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(19 * SEC);
    expect(h.engines.length).toBe(1);
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(h.stills.at(-1)).toBe(false);
    expect(h.engines.length).toBe(2);
    expect(h.engine(1).stopped).toBe(false);
    c.stop();
  });
});

describe("rule 4: no new frame for 6 s", () => {
  it("reconnects twice, then shows stills on the third time", async () => {
    const c = new LiveController(h.deps);
    c.setMode("hd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(6 * SEC);
    expect(h.engines.length).toBe(2);
    h.engine(1).emit({ type: "firstframe" });
    h.engine(1).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(6 * SEC);
    expect(h.engines.length).toBe(3);
    h.engine(2).emit({ type: "firstframe" });
    h.engine(2).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(6 * SEC);
    expect(h.stills.at(-1)).toBe(true);
    expect(h.engine(2).stopped).toBe(true);
    c.stop();
  });
});

describe("rule 6: lag over 2.5 s for 6 s", () => {
  it("reconnects, then waits out the cooldown before the next lag reconnect", async () => {
    const c = new LiveController(h.deps);
    c.setMode("hd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 6, 3);
    expect(h.engines.length).toBe(2);
    h.engine(1).emit({ type: "firstframe" });
    expect(h.engine(0).stopped).toBe(true);
    await lagFor(() => h.engine(1), 6, 3);
    expect(h.engines.length).toBe(2);
    await lagFor(() => h.engine(1), 24, 3);
    expect(h.engines.length).toBe(3);
    c.stop();
  });
});

describe("rules 7 and 12: auto down to SD, fixed quality", () => {
  it("goes to SD when there is no picture in 6 s", async () => {
    const c = new LiveController(h.deps);
    c.start();
    await vi.advanceTimersByTimeAsync(6 * SEC);
    expect(h.urlQualities.at(-1)).toBe("sd");
    h.engine(1).emit({ type: "firstframe" });
    expect(c.snapshot().quality).toBe("sd");
    c.stop();
  });

  it("goes to SD when lag is over 2.5 s for 5 s", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    expect(h.urlQualities.at(-1)).toBe("sd");
    c.stop();
  });

  it("goes to SD on the third stall in 60 s", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    for (let i = 0; i < 3; i++) {
      h.engine(0).emit({ type: "stall" });
      h.engine(0).emit({ type: "resume" });
      await vi.advanceTimersByTimeAsync(SEC);
    }
    expect(h.urlQualities.at(-1)).toBe("sd");
    c.stop();
  });

  it("never switches quality or probes when fixed", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 30, 3);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(h.urlQualities.every((q) => q === "sd")).toBe(true);
    c.stop();
  });
});

describe("rule 8 and 9: HD probe from SD", () => {
  async function autoOnSd(): Promise<LiveController> {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    return c;
  }

  it("probes HD after 30 s clean on SD in the hidden slot and swaps after a clean 10 s", async () => {
    const c = await autoOnSd();
    await vi.advanceTimersByTimeAsync(30 * SEC);
    expect(h.engines.length).toBe(3);
    expect(h.urlQualities.at(-1)).toBe("hd");
    expect(h.engines[2]?.slot).toBe(0);
    const probe = h.engine(2);
    probe.emit({ type: "firstframe" });
    probe.emit({ type: "lag", seconds: 0.1 });
    await vi.advanceTimersByTimeAsync(10 * SEC);
    expect(c.snapshot().quality).toBe("hd");
    expect(h.shown.at(-1)).toBe(0);
    expect(h.engine(1).stopped).toBe(true);
    expect(probe.stopped).toBe(false);
    c.stop();
  });

  it("probe passes only after 10 s with lag under 0.5", async () => {
    const c = await autoOnSd();
    await vi.advanceTimersByTimeAsync(30 * SEC);
    const probe = h.engine(2);
    probe.emit({ type: "firstframe" });
    probe.emit({ type: "lag", seconds: 0.1 });
    await vi.advanceTimersByTimeAsync(9 * SEC);
    expect(c.snapshot().quality).toBe("sd");
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(c.snapshot().quality).toBe("hd");
    c.stop();
  });

  it("fails the probe on a stall and blocks HD for 1 min", async () => {
    const c = await autoOnSd();
    await vi.advanceTimersByTimeAsync(30 * SEC);
    const probe = h.engine(2);
    probe.emit({ type: "firstframe" });
    probe.emit({ type: "stall" });
    expect(probe.stopped).toBe(true);
    expect(c.snapshot().quality).toBe("sd");
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    c.stop();
  });

  it("fails the probe when it is not clean by 25 s", async () => {
    const c = await autoOnSd();
    await vi.advanceTimersByTimeAsync(30 * SEC);
    const probe = h.engine(2);
    probe.emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(25 * SEC);
    expect(probe.stopped).toBe(true);
    expect(c.snapshot().quality).toBe("sd");
    c.stop();
  });

  it("probe fails with high lag at 25 s", async () => {
    const c = await autoOnSd();
    await vi.advanceTimersByTimeAsync(30 * SEC);
    const probe = h.engine(2);
    probe.emit({ type: "firstframe" });
    await lagFor(() => probe, 25, 3);
    expect(probe.stopped).toBe(true);
    expect(c.snapshot().quality).toBe("sd");
    c.stop();
  });
});

describe("rule 10: blocks after failed probes", () => {
  it("blocks 2 min after a second failed probe", async () => {
    h = makeHarness();
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(30 * SEC);
    h.engine(2).emit({ type: "firstframe" });
    h.engine(2).emit({ type: "stall" });
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(h.engines.length).toBe(4);
    h.engine(3).emit({ type: "firstframe" });
    h.engine(3).emit({ type: "stall" });
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(2 * MIN);
    c.stop();
  });

  it("blocks HD for 1 min after falling to SD right after an upgrade", async () => {
    h = makeHarness();
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(30 * SEC);
    h.engine(2).emit({ type: "firstframe" });
    h.engine(2).emit({ type: "lag", seconds: 0.1 });
    await vi.advanceTimersByTimeAsync(10 * SEC);
    expect(c.snapshot().quality).toBe("hd");
    await lagFor(() => h.engine(2), 5, 3);
    expect(h.urlQualities.at(-1)).toBe("sd");
    h.engine(3).emit({ type: "firstframe" });
    expect(c.snapshot().quality).toBe("sd");
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    c.stop();
  });
});

describe("rule 11: hide and show", () => {
  it("stops every engine on hide and connects again on the same slot on show", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.hide();
    expect(h.engine(0).stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(h.engines.length).toBe(1);
    c.show();
    expect(h.engines.length).toBe(2);
    expect(h.engines[1]?.slot).toBe(0);
    expect(h.engine(1).stopped).toBe(false);
    c.stop();
  });
});

describe("lifecycle", () => {
  it("leaves no timers after stop", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    c.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(h.engine(0).stopped).toBe(true);
  });
});

describe("refused play waits for a tap", () => {
  it("runs no stall, frozen or no-picture rule while waiting", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(h.engines.length).toBe(1);
    expect(h.urlQualities).toEqual(["hd"]);
    expect(h.stills).toEqual([]);
    expect(h.notes).toContain("tap-wait");
    c.stop();
  });

  it("reconnects once when no picture follows the tap", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    await vi.advanceTimersByTimeAsync(5 * SEC);
    c.tap();
    expect(h.notes).toContain("tap-go");
    await vi.advanceTimersByTimeAsync(9 * SEC);
    expect(h.engines.length).toBe(1);
    await vi.advanceTimersByTimeAsync(2 * SEC);
    expect(h.engines.length).toBe(2);
    expect(h.notes).toContain("rekick");
    c.stop();
  });

  it("does not reconnect when a picture follows the tap", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    c.tap();
    h.engine(0).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(30 * SEC);
    expect(h.engines.length).toBe(1);
    c.stop();
  });

  it("ignores a tap when nothing is waiting", async () => {
    const c = new LiveController(h.deps);
    c.start();
    c.tap();
    expect(h.notes).not.toContain("tap-go");
    c.stop();
  });
});

describe("waiting for a tap: no stale state after it ends", () => {
  it("stop ends the wait with tap-go", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    c.stop();
    expect(h.notes).toContain("tap-go");
  });

  it("show after hide ends the wait with tap-go", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    c.hide();
    c.show();
    expect(h.notes).toContain("tap-go");
    c.stop();
  });

  it("stalls and lag during the wait do not count after the tap", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "error", reason: "refused" });
    h.engine(0).emit({ type: "stall" });
    await lagFor(() => h.engine(0), 20, 3);
    c.tap();
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(h.engines.length).toBe(1);
    c.stop();
  });

  it("a socket error during the wait reconnects at once after the tap", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    h.engine(0).emit({ type: "error", reason: "socket" });
    c.tap();
    expect(h.engines.length).toBe(2);
    expect(h.notes).toContain("rekick");
    c.stop();
  });
});

describe("refused or failed pending engines", () => {
  it("drops a refused rekick engine at once and keeps the picture", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(6 * SEC);
    expect(h.engines.length).toBe(2);
    h.engine(1).emit({ type: "error", reason: "refused" });
    expect(h.engine(1).stopped).toBe(true);
    expect(h.engine(0).stopped).toBe(false);
    expect(h.notes).not.toContain("tap-wait");
    c.stop();
  });

  it("a refused user switch keeps the picture and reports the failure", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("sd");
    h.engine(1).emit({ type: "error", reason: "refused" });
    expect(h.switchFailed).toEqual(["sd"]);
    expect(h.engine(0).stopped).toBe(false);
    expect(h.notes).not.toContain("tap-wait");
    c.stop();
  });

  it("a user switch with a socket error reports the failure, not a rekick", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("sd");
    h.engine(1).emit({ type: "error", reason: "socket" });
    expect(h.switchFailed).toEqual(["sd"]);
    expect(h.engines.length).toBe(2);
    c.stop();
  });
});

describe("quality reports", () => {
  it("reports the quality on start and after a switch", () => {
    const c = new LiveController(h.deps);
    c.start();
    expect(h.qualities).toEqual([["hd", false]]);
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("sd");
    h.engine(1).emit({ type: "firstframe" });
    expect(h.qualities.at(-1)).toEqual(["sd", false]);
    c.stop();
  });

  it("SD with no data twice falls back to HD and reports no sub stream", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    await vi.advanceTimersByTimeAsync(45 * SEC);
    expect(h.qualities.at(-1)).toEqual(["hd", true]);
    c.stop();
  });
});

describe("pause and resume", () => {
  it("stops the engine and leaves no timer running", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    expect(h.engine(0).stopped).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(h.notes).toContain("paused");
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(h.engines.length).toBe(1);
    c.stop();
  });

  it("a tap while paused neither starts nor ends the pause", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    c.tap();
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(h.engines.length).toBe(1);
    expect(h.notes).not.toContain("resumed");
    c.stop();
  });

  it("resume connects at live on the visible slot", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    c.resume();
    expect(h.engines.length).toBe(2);
    expect(h.engines[1]?.slot).toBe(0);
    expect(h.urlQualities.at(-1)).toBe("hd");
    expect(h.notes).toContain("resumed");
    c.stop();
  });

  it("a quality picked while paused is reported at once and used on resume", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    c.setMode("sd");
    expect(h.qualities.at(-1)).toEqual(["sd", false]);
    expect(h.engines.length).toBe(1);
    c.resume();
    expect(h.urlQualities.at(-1)).toBe("sd");
    c.stop();
  });

  it("a pause survives hide and show", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    c.hide();
    c.show();
    await vi.advanceTimersByTimeAsync(60 * SEC);
    expect(h.engines.length).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    c.resume();
    expect(h.engines.length).toBe(2);
    c.stop();
  });

  it("resume after hide starts when the card is shown again", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    c.hide();
    c.resume();
    expect(h.engines.length).toBe(1);
    c.show();
    expect(h.engines.length).toBe(2);
    c.stop();
  });

  it("ends a tap wait with tap-go when paused", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "error", reason: "refused" });
    c.pause();
    expect(h.notes).toContain("tap-go");
    c.stop();
  });
});

describe("refresh from the Trực tiếp pill", () => {
  it("reconnects on the visible slot when the picture is behind", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "lag", seconds: 3.5 });
    c.refresh();
    expect(h.engines.length).toBe(2);
    expect(h.engines[1]?.slot).toBe(0);
    expect(h.engine(0).stopped).toBe(true);
    c.stop();
  });

  it("does nothing while paused", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.pause();
    c.refresh();
    expect(h.engines.length).toBe(1);
    c.stop();
  });

  it("keeps the still up when it reconnects from stills", async () => {
    const c = new LiveController(h.deps);
    c.start();
    await vi.advanceTimersByTimeAsync(11 * SEC);
    expect(h.stills).toEqual([true]);
    const before = h.engines.length;
    c.refresh();
    expect(h.engines.length).toBe(before + 1);
    expect(h.stills).toEqual([true]);
    c.stop();
  });
});

describe("behind notes", () => {
  it("reports behind above 3 s of lag and caught-up when it drops", () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "lag", seconds: 2.9 });
    expect(h.notes).not.toContain("behind");
    h.engine(0).emit({ type: "lag", seconds: 3.5 });
    h.engine(0).emit({ type: "lag", seconds: 3.8 });
    expect(h.notes.filter((n) => n === "behind").length).toBe(1);
    h.engine(0).emit({ type: "lag", seconds: 0.2 });
    expect(h.notes).toContain("caught-up");
    c.stop();
  });
});

describe("pinned to iPhone video fullscreen", () => {
  it("blocks the HD probe after 3 min on SD", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    c.setPinned(true);
    await vi.advanceTimersByTimeAsync(4 * MIN);
    expect(h.engines.length).toBe(2);
    expect(c.snapshot().quality).toBe("sd");
    c.stop();
  });

  it("blocks the lag reconnect and allows it again when unpinned", async () => {
    const c = new LiveController(h.deps);
    c.setMode("hd");
    c.start();
    c.setPinned(true);
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 10, 3);
    expect(h.engines.length).toBe(1);
    c.setPinned(false);
    await lagFor(() => h.engine(0), 6, 3);
    expect(h.engines.length).toBe(2);
    c.stop();
  });
});

describe("picking Auto from SD", () => {
  it("SD then auto probes HD at once and keeps SD on screen until 10 s clean", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    expect(h.urlQualities.at(-1)).toBe("hd");
    expect(c.snapshot().probing).toBe(true);
    expect(h.engines[1]?.slot).toBe(1);
    expect(c.snapshot().quality).toBe("sd");
    h.engine(1).emit({ type: "firstframe" });
    h.engine(1).emit({ type: "lag", seconds: 0.1 });
    await vi.advanceTimersByTimeAsync(9 * SEC);
    expect(c.snapshot().quality).toBe("sd");
    expect(h.shown.at(-1)).toBe(0);
    await vi.advanceTimersByTimeAsync(1 * SEC);
    expect(c.snapshot().quality).toBe("hd");
    expect(h.shown.at(-1)).toBe(1);
    c.stop();
  });

  it("a repeated auto pick launches nothing", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    const count = h.engines.length;
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    expect(h.engines.length).toBe(count);
    c.stop();
  });

  it("auto while the SD switch is still pending stays on HD", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("sd");
    expect(h.urlQualities.at(-1)).toBe("sd");
    c.setMode("auto");
    expect(h.engine(1).stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(15 * SEC);
    expect(h.engines.length).toBe(2);
    expect(c.snapshot().quality).toBe("hd");
    c.stop();
  });

  it("a refused probe keeps SD, reports no switch failure and retries after 1 min", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    h.engine(1).emit({ type: "error", reason: "refused" });
    expect(h.switchFailed).toEqual([]);
    expect(c.snapshot().quality).toBe("sd");
    expect(h.engine(0).stopped).toBe(false);
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(h.engines.length).toBe(3);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("an SD stall during a probe fails it and blocks HD for 1 min", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    h.engine(0).emit({ type: "stall" });
    expect(h.engine(1).stopped).toBe(true);
    expect(c.snapshot().quality).toBe("sd");
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    c.stop();
  });

  it("an SD lag over 1.5 s during a probe fails it and blocks HD for 1 min", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    h.engine(0).emit({ type: "lag", seconds: 2 });
    expect(h.engine(1).stopped).toBe(true);
    expect(c.snapshot().quality).toBe("sd");
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    c.stop();
  });

  it("the next probes wait 1, 2, 5, 5 min after failures", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    for (const [i, min] of [1, 2, 5, 5].entries()) {
      const probe = h.engine(i + 1);
      probe.emit({ type: "firstframe" });
      probe.emit({ type: "stall" });
      expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(min * MIN);
      await vi.advanceTimersByTimeAsync(min * MIN);
      expect(h.engines.length).toBe(i + 3);
    }
    c.stop();
  });

  it("5 min clean on HD resets the failure counters", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    c.setMode("auto");
    await vi.advanceTimersByTimeAsync(SEC);
    h.engine(1).emit({ type: "firstframe" });
    h.engine(1).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(1 * MIN);
    h.engine(2).emit({ type: "firstframe" });
    h.engine(2).emit({ type: "lag", seconds: 0.1 });
    await vi.advanceTimersByTimeAsync(10 * SEC);
    expect(c.snapshot().quality).toBe("hd");
    await vi.advanceTimersByTimeAsync(5 * MIN + SEC);
    await lagFor(() => h.engine(2), 5, 3);
    expect(h.urlQualities.at(-1)).toBe("sd");
    h.engine(3).emit({ type: "firstframe" });
    expect(c.snapshot().quality).toBe("sd");
    await vi.advanceTimersByTimeAsync(1 * MIN);
    expect(h.engines.length).toBe(5);
    h.engine(4).emit({ type: "firstframe" });
    h.engine(4).emit({ type: "stall" });
    expect(c.snapshot().hdBlockedUntil - Date.now()).toBe(1 * MIN);
    c.stop();
  });

  it("hide and show on SD do not restart the 30 s wait", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    c.hide();
    await vi.advanceTimersByTimeAsync(20 * SEC);
    c.show();
    h.engine(h.engines.length - 1).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(9500);
    expect(h.urlQualities.at(-1)).toBe("sd");
    await vi.advanceTimersByTimeAsync(500);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("no probe before the first picture of a session", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    c.hide();
    await vi.advanceTimersByTimeAsync(3 * MIN);
    c.show();
    const count = h.engines.length;
    await vi.advanceTimersByTimeAsync(5 * SEC);
    expect(h.engines.length).toBe(count);
    expect(c.snapshot().probing).toBe(false);
    c.stop();
  });

  it("auto picked while hidden or paused stays on SD and probes once a picture is back", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    c.hide();
    c.setMode("auto");
    expect(c.snapshot().quality).toBe("sd");
    expect(h.engines.length).toBe(1);
    c.show();
    h.engine(1).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(SEC);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();

    const p = new LiveController(h.deps);
    p.setMode("sd");
    p.start();
    p.pause();
    p.setMode("auto");
    expect(p.snapshot().quality).toBe("sd");
    p.resume();
    h.engine(h.engines.length - 1).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(SEC);
    expect(h.urlQualities.at(-1)).toBe("hd");
    p.stop();
  });
});

describe("Auto start quality from the last good one", () => {
  function withWrites(): { writes: string[]; deps: typeof h.deps } {
    const writes: string[] = [];
    return {
      writes,
      deps: { ...h.deps, onAutoQuality: (q) => writes.push(q) },
    };
  }

  it("starts on remembered SD and probes HD after 30 s; the passed test writes HD", async () => {
    const { writes, deps } = withWrites();
    const c = new LiveController(deps);
    c.start("sd");
    expect(c.snapshot().quality).toBe("sd");
    h.engine(0).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(30 * SEC);
    expect(h.urlQualities.at(-1)).toBe("hd");
    const probe = h.engine(1);
    probe.emit({ type: "firstframe" });
    probe.emit({ type: "lag", seconds: 0.1 });
    await vi.advanceTimersByTimeAsync(10 * SEC);
    expect(c.snapshot().quality).toBe("hd");
    expect(writes).toEqual(["hd"]);
    c.stop();
  });

  it("an offline camera on remembered SD writes nothing", async () => {
    const { writes, deps } = withWrites();
    const c = new LiveController(deps);
    c.start("sd");
    await vi.advanceTimersByTimeAsync(40 * SEC);
    expect(writes).toEqual([]);
    c.stop();
  });

  it("a fall back to SD with a frame writes SD", async () => {
    const { writes, deps } = withWrites();
    const c = new LiveController(deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await lagFor(() => h.engine(0), 5, 3);
    h.engine(1).emit({ type: "firstframe" });
    expect(writes).toEqual(["sd"]);
    c.stop();
  });

  it("fixed HD and SD ignore the remembered quality and write nothing", async () => {
    const { writes, deps } = withWrites();
    const hd = new LiveController(deps);
    hd.setMode("hd");
    hd.start("sd");
    expect(hd.snapshot().quality).toBe("hd");
    hd.stop();
    const sd = new LiveController(deps);
    sd.setMode("sd");
    sd.start("hd");
    expect(sd.snapshot().quality).toBe("sd");
    sd.stop();
    const fixed = new LiveController(deps);
    fixed.setMode("sd");
    fixed.start();
    fixed.stop();
    const picked = new LiveController(deps);
    picked.start();
    h.engine(h.engines.length - 1).emit({ type: "firstframe" });
    picked.setMode("sd");
    h.engine(h.engines.length - 1).emit({ type: "firstframe" });
    picked.stop();
    expect(writes).toEqual([]);
  });

  it("no sub stream: a remembered SD ends on HD and writes nothing", async () => {
    const { writes, deps } = withWrites();
    const c = new LiveController(deps);
    c.start("sd");
    await vi.advanceTimersByTimeAsync(45 * SEC);
    expect(h.qualities.at(-1)).toEqual(["hd", true]);
    expect(writes).toEqual([]);
    c.stop();
  });
});

describe("HD freeze drops to SD fast", () => {
  it("a stall of 3 s starts SD, and bytes, stall, lag and buffer do not cancel it", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(h.urlQualities.at(-1)).toBe("sd");
    expect(h.engines.length).toBe(2);
    h.engine(0).flowing = false;
    h.engine(0).emit({ type: "buffer" });
    h.engine(0).emit({ type: "lag", seconds: 3 });
    await vi.advanceTimersByTimeAsync(2 * SEC);
    expect(h.engines.length).toBe(2);
    expect(h.engine(1).stopped).toBe(false);
    h.engine(1).emit({ type: "firstframe" });
    expect(c.snapshot().quality).toBe("sd");
    expect(h.shown.at(-1)).toBe(1);
    expect(h.engine(0).stopped).toBe(true);
    c.stop();
  });

  it("an SD run that errors is dropped and HD reconnects on the normal rule", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    h.engine(1).emit({ type: "error", reason: "socket" });
    expect(h.engine(1).stopped).toBe(true);
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(h.engines.length).toBe(3);
    expect(h.urlQualities.at(-1)).toBe("hd");
    expect(c.snapshot().quality).toBe("hd");
    c.stop();
  });

  it("SD that never draws: HD reconnects about 15 s after the freeze", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(16 * SEC);
    expect(h.engines.length).toBe(3);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("no sub stream: a frozen HD reconnects as before and does not try SD", async () => {
    const c = new LiveController(h.deps);
    c.setMode("sd");
    c.start();
    await vi.advanceTimersByTimeAsync(45 * SEC);
    expect(h.qualities.at(-1)).toEqual(["hd", true]);
    c.setMode("auto");
    h.engines.at(-1)?.engine.emit({ type: "firstframe" });
    const before = h.urlQualities.length;
    h.engines.at(-1)?.engine.emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(7 * SEC);
    expect(h.urlQualities.slice(before)).toEqual(["hd"]);
    c.stop();
  });

  it("fixed HD reconnects after 6 s as before", async () => {
    const c = new LiveController(h.deps);
    c.setMode("hd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "stall" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(h.engines.length).toBe(1);
    await vi.advanceTimersByTimeAsync(3 * SEC);
    expect(h.engines.length).toBe(2);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("an offline camera shows stills", async () => {
    const c = new LiveController(h.deps);
    c.start();
    await vi.advanceTimersByTimeAsync(11 * SEC);
    expect(h.stills.at(-1)).toBe(true);
    c.stop();
  });
});

describe("too slow HD notices sooner (A5)", () => {
  // One lag sample per second: `at(i)` gives the seconds value for sample i.
  async function samples(
    count: number,
    at: (i: number) => number,
    arriving: boolean | undefined = true,
  ): Promise<void> {
    for (let i = 0; i < count; i++) {
      h.engine(h.engines.length - 1).emit({
        type: "lag",
        seconds: at(i),
        arriving,
      });
      await vi.advanceTimersByTimeAsync(SEC);
    }
  }

  it("60 % delivery starts SD about 6 s after the 3 s warm-up, not before", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    const t0 = Date.now();
    let sdAt = -1;
    for (let i = 0; i < 14; i++) {
      h.engine(0).emit({ type: "lag", seconds: 0.4 * i, arriving: true });
      if (sdAt < 0 && h.urlQualities.at(-1) === "sd") sdAt = Date.now() - t0;
      await vi.advanceTimersByTimeAsync(SEC);
    }
    expect(sdAt).toBeGreaterThanOrEqual(8 * SEC);
    expect(sdAt).toBeLessThanOrEqual(10 * SEC);
    c.stop();
  });

  it("nothing in the 3 s warm-up after the first frame", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    h.engine(0).emit({ type: "lag", seconds: 0, arriving: true });
    await vi.advanceTimersByTimeAsync(SEC);
    h.engine(0).emit({ type: "lag", seconds: 3, arriving: true });
    await vi.advanceTimersByTimeAsync(SEC);
    h.engine(0).emit({ type: "lag", seconds: 6, arriving: true });
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("a catch-up burst does not start SD", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    await samples(1, () => 0.2);
    await samples(1, () => 2.4);
    await samples(3, () => 0.3);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("one sample 2 s behind is not enough", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    await samples(1, () => 0.2);
    await samples(1, () => 2.4);
    await samples(1, () => 2.4, false);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("no arriving data: the freeze rule only", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await samples(8, (i) => 0.4 * i, undefined);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("slow drift of 0.1 per s does not start SD", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await samples(20, (i) => 0.1 * i);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });

  it("fixed HD ignores the growing lag", async () => {
    const c = new LiveController(h.deps);
    c.setMode("hd");
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await samples(8, (i) => 0.4 * i);
    expect(h.urlQualities.every((q) => q === "hd")).toBe(true);
    c.stop();
  });

  it("hide clears the window: the old samples do not count after show", async () => {
    const c = new LiveController(h.deps);
    c.start();
    h.engine(0).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    await samples(1, () => 0.4);
    await samples(1, () => 2.3);
    c.hide();
    c.show();
    h.engine(h.engines.length - 1).emit({ type: "firstframe" });
    await vi.advanceTimersByTimeAsync(3 * SEC);
    await samples(2, () => 2.5);
    expect(h.urlQualities.at(-1)).toBe("hd");
    c.stop();
  });
});
