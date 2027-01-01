import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrigateEvent } from "../src/events/parse";
import { EventStore } from "../src/events/store";
import type { HomeAssistant } from "../src/ha";

const event = { id: "1700000000.1-abc", hasSnapshot: false } as FrigateEvent;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("signing slots", () => {
  it("three hung signings do not block a fourth for more than 20 s", async () => {
    const hung = (): Promise<never> => new Promise<never>(() => undefined);
    const calls: number[] = [];
    let n = 0;
    const hass: HomeAssistant = {
      callWS: <T>() => {
        calls.push(n++);
        if (calls.length <= 3) return hung() as Promise<T>;
        return Promise.resolve({ path: "/signed" } as T);
      },
      states: {},
      hassUrl: (path: string) => `http://ha${path}`,
    };
    const store = new EventStore(() => hass, "inst", "cam");
    const outcomes = [1, 2, 3].map((_, i) =>
      store.image(event).then(
        () => `done ${i}`,
        () => `failed ${i}`,
      ),
    );
    const fourth = store.image(event);
    await vi.advanceTimersByTimeAsync(19_000);
    expect(calls.length).toBe(3);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await Promise.all(outcomes)).toEqual([
      "failed 0",
      "failed 1",
      "failed 2",
    ]);
    expect(calls.length).toBe(4);
    expect(await fourth).toBe("http://ha/signed");
  });
});
