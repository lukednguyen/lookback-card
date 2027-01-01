import { test as base, expect } from "@playwright/test";

// Every spec imports test from here: an uncaught error in the page fails the test.
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await use(page);
    expect(errors, "uncaught page errors").toEqual([]);
  },
});

export { expect };
