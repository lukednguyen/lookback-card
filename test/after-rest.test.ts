import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfterRest } from "../src/ui/after-rest";

describe("AfterRest", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hands over the last value once after a rest", () => {
    const done = vi.fn();
    const rest = new AfterRest<number>(done);
    rest.hold(1);
    rest.hold(2);
    rest.hold(3);
    rest.release();
    vi.advanceTimersByTime(249);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith(3);
  });

  it("waits for release before handing over", () => {
    const done = vi.fn();
    const rest = new AfterRest<number>(done);
    rest.hold(1);
    vi.advanceTimersByTime(1000);
    expect(done).not.toHaveBeenCalled();
  });

  it("flush hands over at once and clears the value", () => {
    const done = vi.fn();
    const rest = new AfterRest<number>(done);
    rest.hold(4);
    rest.release();
    rest.flush();
    expect(done).toHaveBeenCalledWith(4);
    expect(rest.value).toBeNull();
    vi.advanceTimersByTime(500);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("cancel drops the value", () => {
    const done = vi.fn();
    const rest = new AfterRest<number>(done);
    rest.hold(4);
    rest.release();
    rest.cancel();
    vi.advanceTimersByTime(500);
    expect(done).not.toHaveBeenCalled();
    expect(rest.value).toBeNull();
  });
});
