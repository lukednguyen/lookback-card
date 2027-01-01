import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeAssistant } from "../src/ha";
import { RecordingStore } from "../src/recordings/store";

// Hour change under test: a multiple of 3600 s, 1 min after the fake clock starts.
const H = 3600 * 499_500;
const BASE = H - 2 * 3600;
// Frigate saves each 10 s file this many seconds after its end: 12, 35 and 50 s in turn.
const DELAYS = [12, 35, 50];

interface Fake {
  down: boolean;
  stop: number;
  calls: { after: number; before: number }[];
  hass: HomeAssistant;
  summary: unknown[];
}

// A camera that records 10 s files from BASE until `stop` (wall s); the reply has the files saved by now.
function fakeFrigate(): Fake {
  const fake: Fake = {
    down: false,
    stop: Infinity,
    calls: [],
    summary: [],
    hass: {
      callWS: <T>(msg: {
        type: string;
        [key: string]: unknown;
      }): Promise<T> => {
        if (msg.type === "frigate/recordings/summary")
          return Promise.resolve(fake.summary as T);
        const after = Number(msg.after);
        const before = Number(msg.before);
        fake.calls.push({ after, before });
        if (fake.down) return Promise.reject(new Error("down"));
        const now = Date.now() / 1000;
        const out: { start_time: number; end_time: number }[] = [];
        for (
          let k = Math.max(0, Math.floor((after - BASE) / 10) - 1);
          BASE + 10 * k < before;
          k++
        ) {
          const start = BASE + 10 * k;
          if (start + 10 <= after || start >= fake.stop) continue;
          if (start + 10 + (DELAYS[k % 3] ?? 0) > now) continue;
          out.push({ start_time: start, end_time: start + 10 });
        }
        return Promise.resolve(out as T);
      },
      states: {},
      hassUrl: (path: string) => path,
    },
  };
  return fake;
}

function newStore(fake: Fake): RecordingStore {
  return new RecordingStore(
    () => fake.hass,
    "frigate",
    "front_door",
    () => undefined,
  );
}

// Runs the clock for `ms`, asking for the hours from `from` on, as the playback tick does.
async function runFor(
  store: RecordingStore,
  ms: number,
  from = H - 3600,
): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    store.ensure(from, Date.now() / 1000 + 10_000);
    await vi.advanceTimersByTimeAsync(250);
  }
}

function covered(
  pieces: [number, number, number?][] | null | undefined,
  t: number,
): boolean {
  return (pieces ?? []).some(([s, e]) => s <= t && t < e);
}

describe("RecordingStore: a failed hour is asked again after 10 s", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("does not retry at once, retries after 10 s", async () => {
    let hourCalls = 0;
    const hass: HomeAssistant = {
      callWS: <T>(msg: {
        type: string;
        [key: string]: unknown;
      }): Promise<T> => {
        if (msg.type === "frigate/recordings/summary")
          return Promise.resolve("[]" as T);
        hourCalls++;
        return Promise.reject(new Error("down"));
      },
      states: {},
      hassUrl: (path: string) => path,
    };
    const store = new RecordingStore(
      () => hass,
      "frigate",
      "front_door",
      () => undefined,
    );
    await store.load();
    const now = Date.now() / 1000;

    store.ensure(now, now);
    await vi.advanceTimersByTimeAsync(0);
    expect(hourCalls).toBe(1);

    // Still inside the pause: no new call however often ensure runs.
    store.ensure(now, now);
    await vi.advanceTimersByTimeAsync(5_000);
    store.ensure(now, now);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(hourCalls).toBe(1);

    // After 10 s the hour is free again.
    await vi.advanceTimersByTimeAsync(1_500);
    store.ensure(now, now);
    await vi.advanceTimersByTimeAsync(0);
    expect(hourCalls).toBe(2);
    store.dispose();
  });
});

describe("RecordingStore: the hour that is still recording", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: (H - 30) * 1000 });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("ten minutes after the hour change the new hour is covered up to now", async () => {
    const fake = fakeFrigate();
    const store = newStore(fake);
    await store.load();
    await runFor(store, 630_000);
    const now = Date.now() / 1000;
    const pieces = store.hours.get(H);
    expect(pieces?.length ?? 0).toBeGreaterThan(0);
    expect(pieces?.at(-1)?.[1]).toBeGreaterThanOrEqual(now - 60);
    store.dispose();
  });

  it("the band has no break in the first minute of the hour", async () => {
    const fake = fakeFrigate();
    const store = newStore(fake);
    await store.load();
    await runFor(store, 30_000);
    for (let i = 0; i < 60; i++) {
      await runFor(store, 1_000);
      expect(covered(store.hours.get(H), Date.now() / 1000)).toBe(true);
    }
    store.dispose();
  });

  it("a recording that stops at minute 5 shows a gap within 2 minutes", async () => {
    const fake = fakeFrigate();
    fake.stop = H + 300;
    const store = newStore(fake);
    await store.load();
    await runFor(store, 420_000 + 30_000);
    expect(covered(store.hours.get(H), H + 400)).toBe(false);
    store.dispose();
  });

  it("reads an hour about twice a minute while it is not final", async () => {
    const fake = fakeFrigate();
    const store = newStore(fake);
    await store.load();
    await runFor(store, 120_000 + 30_000);
    fake.calls.length = 0;
    await runFor(store, 60_000, H);
    const reads = fake.calls.filter((c) => c.after === H).length;
    expect(reads).toBeGreaterThanOrEqual(1);
    expect(reads).toBeLessThanOrEqual(3);
    store.dispose();
  });

  it("stops reading an hour once it is final", async () => {
    const fake = fakeFrigate();
    const store = newStore(fake);
    await store.load();
    await runFor(store, 3_700_000 + 30_000, H);
    fake.calls.length = 0;
    await runFor(store, 300_000, H);
    expect(fake.calls.filter((c) => c.after === H)).toHaveLength(0);
    store.dispose();
  });

  it("a failed re-read keeps the pieces already shown", async () => {
    const fake = fakeFrigate();
    const store = newStore(fake);
    await store.load();
    await runFor(store, 100_000, H);
    const before = JSON.stringify(store.hours.get(H));
    expect(before).not.toBe("[]");
    fake.down = true;
    await runFor(store, 35_000, H);
    expect(JSON.stringify(store.hours.get(H))).toBe(before);
    fake.down = false;
    await runFor(store, 60_000, H);
    expect(covered(store.hours.get(H), Date.now() / 1000)).toBe(true);
    store.dispose();
  });

  it("a summary refresh keeps the pieces of an hour it lists as partial", async () => {
    const fake = fakeFrigate();
    const store = newStore(fake);
    await store.load();
    await runFor(store, 100_000, H);
    const before = JSON.stringify(store.hours.get(H));
    const d = new Date(H * 1000);
    const pad = (n: number): string => String(n).padStart(2, "0");
    fake.summary = [
      {
        day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        hours: [{ hour: d.getHours(), duration: 1000, events: 0 }],
      },
    ];
    await store.refresh();
    expect(JSON.stringify(store.hours.get(H))).toBe(before);
    store.dispose();
  });
});
