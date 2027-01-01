import { describe, expect, it } from "vitest";
import { Arrival, frameTime, shownPos } from "../src/recordings/arrive";

describe("Arrival", () => {
  it("is done within 1.5 s of the wanted time", () => {
    const a = new Arrival();
    a.aim(100, 0);
    expect(a.check(10, 101.2, false, true, 1)).toBe("done");
    expect(a.wanted).toBeNull();
  });

  it("is done slightly ahead while playing", () => {
    const a = new Arrival();
    a.aim(100, 0);
    expect(a.check(1000, 102, false, false, 1)).toBe("done");
  });

  it("asks for a seek when off target and not seeking", () => {
    const a = new Arrival();
    a.aim(100, 0);
    expect(a.check(0, 90, false, true, 1)).toBe("seek");
    expect(a.tries).toBe(1);
  });

  it("spaces re-seeks by 250 ms", () => {
    const a = new Arrival();
    a.aim(100, 1000);
    expect(a.check(1000, 90, false, true, 1)).toBe("seek");
    expect(a.check(1100, 90, false, true, 1)).toBe("wait");
    expect(a.check(1300, 90, false, true, 1)).toBe("seek");
  });

  it("gives up after 5 seeks", () => {
    const a = new Arrival();
    a.aim(100, 0);
    let ms = 0;
    for (let i = 0; i < 5; i++) {
      expect(a.check(ms, 90, false, true, 1)).toBe("seek");
      ms += 300;
    }
    expect(a.check(ms, 90, false, true, 1)).toBe("done");
    expect(a.wanted).toBeNull();
  });

  it("waits while a seek is in progress", () => {
    const a = new Arrival();
    a.aim(100, 0);
    expect(a.check(0, 90, true, true, 1)).toBe("wait");
    expect(a.tries).toBe(0);
  });

  it("aim resets the counts", () => {
    const a = new Arrival();
    a.aim(100, 0);
    a.check(0, 90, false, true, 1);
    a.aim(200, 1000);
    expect(a.tries).toBe(0);
    expect(a.wanted).toBe(200);
  });
});

describe("frameTime", () => {
  it("keeps the media time of a frame close to the video time", () => {
    expect(frameTime(50, 49.5)).toBe(50);
  });

  it("uses the video time when the frame is more than 20 s away", () => {
    expect(frameTime(10, 40)).toBe(40);
  });
});

describe("shownPos", () => {
  it("uses the video time when there is no frame", () => {
    expect(shownPos(30, null, false, 1)).toBe(30);
  });

  it("caps the shown position half a second past the frame at rate 1", () => {
    expect(shownPos(31, 30, false, 1)).toBe(30.5);
  });

  it("caps at 4 s past the frame at rate 8", () => {
    expect(shownPos(40, 30, false, 8)).toBe(34);
  });

  it("uses the video time when still", () => {
    expect(shownPos(31, 30, true, 1)).toBe(31);
  });
});
