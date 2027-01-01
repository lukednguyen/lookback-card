import { describe, expect, it } from "vitest";
import { FreezeLadder } from "../src/recordings/freeze";

describe("FreezeLadder", () => {
  it("does nothing before the first frame or while frames keep coming", () => {
    const ladder = new FreezeLadder();
    expect(ladder.check(5000, null)).toBe("none");
    expect(ladder.check(2000, 1000)).toBe("none");
  });

  it("nudges first, reloads from the second freeze, warns from the fourth", () => {
    const ladder = new FreezeLadder();
    expect(ladder.check(3000, 0)).toBe("nudge");
    expect(ladder.check(4600, 0)).toBe("reload");
    expect(ladder.check(6200, 0)).toBe("nudge");
    expect(ladder.check(7800, 0)).toBe("warn");
  });

  it("waits 10 s between reloads", () => {
    const ladder = new FreezeLadder();
    ladder.check(3000, 0);
    expect(ladder.check(4600, 0)).toBe("reload");
    expect(ladder.check(6200, 0)).toBe("nudge");
  });
});
