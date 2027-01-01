import { describe, expect, it } from "vitest";
import { SIGN_S } from "../src/events/store";

describe("signed links", () => {
  it("live for 2 h", () => {
    expect(SIGN_S).toBe(7200);
  });
});
