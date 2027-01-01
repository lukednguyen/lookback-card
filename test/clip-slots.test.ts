import { describe, expect, it } from "vitest";
import { slotOrder, slotTimes } from "../src/clip/slots";

describe("slotTimes", () => {
  it("takes each eighth at its middle when recorded", () => {
    const slots = slotTimes(0, 800, [[0, 800]]);
    expect(slots).toHaveLength(8);
    expect(slots.map((s) => s.at)).toEqual([
      50, 150, 250, 350, 450, 550, 650, 750,
    ]);
    expect(slots[2]).toEqual({ i: 2, t0: 200, t1: 300, at: 250 });
  });

  it("gives no picture for an eighth inside a real gap", () => {
    const slots = slotTimes(0, 800, [
      [0, 100],
      [400, 800],
    ]);
    expect(slots.map((s) => s.at)).toEqual([
      50,
      null,
      null,
      null,
      450,
      550,
      650,
      750,
    ]);
  });

  it("takes the nearest recorded second inside the eighth at a recording edge", () => {
    const slots = slotTimes(0, 800, [[0, 10]]);
    expect(slots[0]?.at).toBe(9);
    expect(slots[1]?.at).toBeNull();
  });

  it("gives no picture for an eighth with less than one recorded second", () => {
    expect(slotTimes(0, 800, [[99.5, 100.5]])[0]?.at).toBeNull();
  });

  it("joins gaps under 2 s, so a file gap is no gap", () => {
    const segs: [number, number][] = [];
    for (let i = 0; i < 80; i++) segs.push([i * 10, i * 10 + 9.96]);
    expect(slotTimes(0, 800, segs).every((s) => s.at !== null)).toBe(true);
  });
});

describe("slotOrder", () => {
  it("goes from the middle of the window outwards", () => {
    expect(slotOrder(8)).toEqual([3, 4, 2, 5, 1, 6, 0, 7]);
  });
});
