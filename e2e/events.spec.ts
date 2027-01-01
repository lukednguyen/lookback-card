import type { Locator, Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import {
  expectRecPicture,
  hintText,
  nowSeconds,
  openCard,
  recState,
  shownWallTime,
} from "./rec";

// Event list, filter, timeline marks and alert links (fake socket and fake HA, see fake-ha.ts).
// The fake day list has four events, 1 to 4 minutes after the day starts (see preview/preview.ts).

const EVENT_COUNT = 4;
const tiles = (page: Page): Locator =>
  page.locator("lookback-card lbc-event-list button.tile");
const note = (page: Page): Locator =>
  page.locator("lookback-card lbc-event-list .note");

// Tiles whose picture has loaded (the fake picture is the svg in fake-ha.ts).
const loadedPictures = (page: Page): Promise<number> =>
  page
    .locator("lookback-card lbc-event-list button.tile img")
    .evaluateAll(
      (els) =>
        els.filter(
          (el) =>
            el instanceof HTMLImageElement &&
            el.complete &&
            el.naturalWidth > 0,
        ).length,
    );

// Start times of the events, as the card has them, in list order.
async function eventStarts(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const list = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-event-list");
    if (!(list instanceof HTMLElement)) return [];
    const events: unknown = Reflect.get(list, "events");
    if (!Array.isArray(events)) return [];
    return events.map((e: { start: number }) => e.start);
  });
}

test("the list shows the day's events", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => tiles(page).count(), { timeout: 10_000 })
    .toBe(EVENT_COUNT);
});

test("picking an event seeks to 3 s before its start and highlights it as it plays", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => tiles(page).count(), { timeout: 10_000 })
    .toBe(EVENT_COUNT);
  const starts = await eventStarts(page);
  const first = starts[0];
  if (first === undefined) throw new Error("no events in the list");
  await tiles(page).nth(0).click();
  await expectRecPicture(page);
  expect(
    Math.abs((await shownWallTime(page)) - (first - 3)),
  ).toBeLessThanOrEqual(2);
  await expect
    .poll(
      () => page.locator("lookback-card lbc-event-list button.tile.on").count(),
      {
        timeout: 15_000,
      },
    )
    .toBe(1);
});

test("with no events the list and the marks still work", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page, { noEvents: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(note(page)).toHaveText("Không có sự kiện");
  await expect(tiles(page)).toHaveCount(0);
  await expect(page.locator("lookback-card lbc-timeline canvas")).toBeVisible();
});

test("the filter keeps the picked name's events", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => tiles(page).count(), { timeout: 10_000 })
    .toBe(EVENT_COUNT);
  await page.locator("lookback-card lbc-day-row button.filter").click();
  const filter = page.locator("lookback-card lbc-event-filter");
  await filter.locator("button", { hasText: "Lan" }).first().click();
  await page.keyboard.press("Escape");
  await expect.poll(() => tiles(page).count()).toBe(1);
});

test("a failing events call shows its text", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page, { eventsFail: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(note(page)).toHaveText("Không tải được sự kiện", {
    timeout: 10_000,
  });
});

const alertPill = (page: Page): Locator =>
  page.locator("lookback-card button.alert");

test("an alert link selects the camera, stays live and shows the pill; the pill jumps to 8 s before", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  const t = Math.floor(nowSeconds() - 1000);
  await openCard(page, `&single=1&cam=front_door&t=${t}`);
  await expectPicture(page);
  await expect(alertPill(page)).toBeVisible();
  expect((await recState(page)).recShown).toBe(false);
  expect(page.url()).not.toContain("cam=");
  expect(page.url()).not.toContain("t=");
  await alertPill(page).click();
  await expectRecPicture(page);
  expect(Math.abs((await shownWallTime(page)) - (t - 8))).toBeLessThanOrEqual(
    3,
  );
});

test("an alert link for another camera selects it, and its pill jumps", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  const t = Math.floor(nowSeconds() - 1000);
  await openCard(page, `&cam=back_yard&t=${t}`);
  await expectPicture(page);
  await expect(alertPill(page)).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const strip = document
          .querySelector("lookback-card")
          ?.shadowRoot?.querySelector("lbc-camera-strip");
        return strip instanceof HTMLElement
          ? Reflect.get(strip, "selected")
          : -1;
      }),
    )
    .toBe(1);
  await alertPill(page).click();
  await expectRecPicture(page);
  expect(Math.abs((await shownWallTime(page)) - (t - 8))).toBeLessThanOrEqual(
    3,
  );
});

test("an alert link reached by popstate shows the pill, and the pill jumps", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const t = Math.floor(nowSeconds() - 1200);
  await page.evaluate((at) => {
    history.pushState(
      {},
      "",
      `/index.html?ws=ws://fake.test&single=1&cam=front_door&t=${at}`,
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, t);
  await expect(alertPill(page)).toBeVisible();
  expect(page.url()).not.toContain("cam=");
  await alertPill(page).click();
  await expectRecPicture(page);
  expect(Math.abs((await shownWallTime(page)) - (t - 8))).toBeLessThanOrEqual(
    3,
  );
});

test("a pill tap on a link 5 s old says the recording is not ready yet", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const t = Math.floor(nowSeconds() - 5);
  await page.evaluate((at) => {
    history.pushState(
      {},
      "",
      `/index.html?ws=ws://fake.test&single=1&cam=front_door&t=${at}`,
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, t);
  await expect(alertPill(page)).toBeVisible();
  await alertPill(page).click();
  await expect(hintText(page)).toContainText("Bản ghi chưa sẵn sàng");
});

test("an alert link for an unknown camera is ignored and the address is cleaned", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  const t = Math.floor(nowSeconds() - 1000);
  await openCard(page, `&single=1&cam=nope&t=${t}`);
  await expectPicture(page);
  expect((await recState(page)).recShown).toBe(false);
  expect(page.url()).not.toContain("cam=");
});

// `&events=16` gives events 15 s apart, each 40 s long, so each overlaps the next one. A tap on
// one of them marks that tile at once and keeps it marked while the time is inside it.
test("tapping one of two overlapping events marks that tile at once and still 4 s later", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1&events=16");
  await expectPicture(page);
  await expect
    .poll(() => tiles(page).count(), { timeout: 10_000 })
    .toBeGreaterThanOrEqual(16);
  const pick = tiles(page).nth(3);
  const label = await pick.textContent();
  await pick.click();
  await expect(
    page.locator("lookback-card lbc-event-list button.tile.on"),
  ).toHaveText(label ?? "", { timeout: 1_000 });
  await page.waitForTimeout(4000);
  await expect(
    page.locator("lookback-card lbc-event-list button.tile.on"),
  ).toHaveText(label ?? "");
});

test("a day without events: the note stays under the date row at the end of the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await fakeSocket(page, {});
  await fakeHa(page, { noEvents: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(note(page)).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect
    .poll(async () => {
      const row = await page.locator("lookback-card lbc-day-row").boundingBox();
      const n = await note(page).boundingBox();
      if (!row || !n) return -Infinity;
      return n.y - (row.y + row.height);
    })
    .toBeGreaterThanOrEqual(-0.5);
});

test("a day change far down the list opens the new day under the date row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => tiles(page).count(), { timeout: 10_000 })
    .toBe(EVENT_COUNT);
  // Room for Home Assistant's header, which the sticky rows keep free.
  await page.addStyleTag({ content: "body { padding-top: 56px !important; }" });
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.locator("lookback-card lbc-day-row button.prev").click();
  await expect
    .poll(
      async () => {
        const row = await page
          .locator("lookback-card lbc-day-row")
          .boundingBox();
        const h = await page
          .locator("lookback-card lbc-event-list h3")
          .first()
          .boundingBox();
        if (!row || !h) return Infinity;
        return Math.abs(h.y - (row.y + row.height));
      },
      { timeout: 10_000 },
    )
    .toBeLessThanOrEqual(2);
});

test("event pictures that fail three times load without any user action", async ({
  page,
}) => {
  const ha = await fakeHa(page, { pictureFailures: 3 });
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 40_000 })
    .toBe(EVENT_COUNT);
  expect(ha.pictures.length).toBeGreaterThanOrEqual(EVENT_COUNT + 3);
});

test("retries already due still run when another picture loads before the next tick", async ({
  page,
}) => {
  const ha = await fakeHa(page, { pictureFailures: 3 });
  // 2400 ms: the good picture must load after the failed ones' retry time and before the next tick.
  await page.route(/picture=1&n=3(&|$)/, async (route) => {
    await new Promise((r) => setTimeout(r, 2400));
    await route.fallback();
  });
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 20_000 })
    .toBe(EVENT_COUNT);
  expect(ha.pictures.length).toBeGreaterThanOrEqual(EVENT_COUNT + 3);
});

test("a picture whose signing fails once appears without any user action", async ({
  page,
}) => {
  await fakeHa(page, { pictureSignFailures: 1 });
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 20_000 })
    .toBe(EVENT_COUNT);
});

test("a picture request that never answers is asked again after its time limit", async ({
  page,
}) => {
  const ha = await fakeHa(page, { pictureHang: 1 });
  await fakeSocket(page, {});
  // The page's load event would wait for the hanging picture.
  await page.goto("/index.html?ws=ws://fake.test&single=1", {
    waitUntil: "commit",
  });
  await expectPicture(page);
  // Real wait: the 8 s stall limit runs on the page clock.
  await expect
    .poll(() => loadedPictures(page), { timeout: 45_000 })
    .toBe(EVENT_COUNT);
  expect(ha.pictures.length).toBeGreaterThanOrEqual(EVENT_COUNT + 1);
});

test("a picture that stops at 30% shows no partial image, is asked again and then shown", async ({
  page,
}) => {
  const ha = await fakeHa(page, { pictureStops: 1 });
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 30_000 })
    .toBe(EVENT_COUNT);
  expect(ha.pictures.length).toBeGreaterThanOrEqual(EVENT_COUNT + 1);
  // Every shown picture is a whole object URL, never a link to the server.
  const srcs = await page
    .locator("lookback-card lbc-event-list button.tile img")
    .evaluateAll((els) => els.map((el) => el.getAttribute("src") ?? ""));
  expect(srcs.every((src) => src.startsWith("blob:"))).toBe(true);
});

test("never more than four event picture requests are open at once", async ({
  page,
}) => {
  const ha = await fakeHa(page, { pictureDelayMs: 1_500 });
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 30_000 })
    .toBe(EVENT_COUNT);
  expect(ha.pictureMax).toBeLessThanOrEqual(4);
});

test("the snapshot request asks for the tile size", async ({ page }) => {
  const ha = await fakeHa(page);
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 20_000 })
    .toBe(EVENT_COUNT);
  expect(ha.pictures.some((u) => u.includes("height=270&quality=70"))).toBe(
    true,
  );
});

test("loaded event pictures are not requested again", async ({ page }) => {
  const ha = await fakeHa(page);
  await fakeSocket(page, {});
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(() => loadedPictures(page), { timeout: 20_000 })
    .toBe(EVENT_COUNT);
  const requested = ha.pictures.length;
  // Real wait: a retry, if one came, would show within this time.
  await page.waitForTimeout(5_000);
  expect(ha.pictures.length).toBe(requested);
});

// Gap in px between the day bar's bottom and the first hour heading; 0 when the list starts under the bar.
async function headingGap(page: Page): Promise<number> {
  const bar = await page.locator("lookback-card .daybar").boundingBox();
  const h = await page
    .locator("lookback-card lbc-event-list h3")
    .first()
    .boundingBox();
  if (!bar || !h) throw new Error("no day bar or heading box");
  return h.y - (bar.y + bar.height);
}

test.describe("opening position", () => {
  test("a restored scroll of 85 px after a reload puts the first hour under the date row", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await page.evaluate(() => window.scrollTo(0, 85));
    await page.reload();
    await expectPicture(page);
    await expect
      .poll(() => headingGap(page), { timeout: 5_000 })
      .toBeLessThanOrEqual(4);
    expect(await headingGap(page)).toBeGreaterThanOrEqual(-4);
  });

  test("a restored deep scroll after a reload puts the first hour under the date row", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.reload();
    await expectPicture(page);
    await expect
      .poll(() => headingGap(page), { timeout: 5_000 })
      .toBeLessThanOrEqual(4);
    expect(await headingGap(page)).toBeGreaterThanOrEqual(-4);
  });

  test("a user scroll 300 ms after the load keeps the position the user made", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await page.evaluate(() => window.scrollTo(0, 85));
    await page.reload({ waitUntil: "commit" });
    await page.waitForTimeout(300);
    await page.mouse.move(200, 300);
    await page.mouse.wheel(0, 200);
    // Real wait: an alignment that fights the user would move the page within this time.
    await page.waitForTimeout(2_000);
    const after = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => window.scrollY)).toBe(after);
  });

  test("a card whose list start is below its line is not moved on the restored page", async ({
    page,
  }) => {
    // A tall block above the card: the list starts well below the date row line at scroll 0.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const block = document.createElement("div");
        block.style.height = "1500px";
        document.body.prepend(block);
      });
    });
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    // Real wait: an alignment would scroll within this time.
    await page.waitForTimeout(2_000);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

// The card's place in the page and the page's header metrics are set before the card loads.
async function placeCard(
  page: Page,
  o: { top: number; width: number; safeTop?: number },
): Promise<void> {
  await page.addInitScript(
    (v) => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = `#host { margin-top: ${v.top}px !important; max-width: ${v.width}px !important; }`;
        document.head.append(style);
        const root = document.documentElement.style;
        root.setProperty("--header-height", "56px");
        if (v.safeTop !== undefined)
          root.setProperty("--safe-area-inset-top", `${v.safeTop}px`);
      });
    },
    { top: o.top, width: o.width, safeTop: o.safeTop },
  );
}

test.describe("room for the card", () => {
  for (const top of [0, 16, 56]) {
    for (const [name, width] of [
      ["one-column", 600],
      ["two-column", 960],
    ] as const) {
      test(`a card placed at ${top} px, ${name}: at scroll 0 the first hour is below the date row`, async ({
        page,
      }) => {
        await placeCard(page, { top, width });
        await fakeSocket(page, {});
        await fakeHa(page);
        await openCard(page, "&single=1");
        await expectPicture(page);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        await expect
          .poll(() => headingGap(page), { timeout: 5_000 })
          .toBeLessThanOrEqual(4);
        expect(await headingGap(page)).toBeGreaterThanOrEqual(-4);
      });
    }
  }

  test("a 59 px safe-area inset with the card at the top of the page leaves no part of the list under the header", async ({
    page,
  }) => {
    await placeCard(page, { top: 0, width: 960, safeTop: 59 });
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await expect
      .poll(() => headingGap(page), { timeout: 5_000 })
      .toBeLessThanOrEqual(4);
    expect(await headingGap(page)).toBeGreaterThanOrEqual(-4);
  });
});

// A link with a known camera selects it and goes to live, with or without a valid time.
test.describe("camera link", () => {
  const EIGHT_DAYS_S = 8 * 86400;
  const cams = (page: Page): Locator =>
    page.locator("lookback-card lbc-camera-strip button.cm");
  const pill = (page: Page): Locator =>
    page.locator("lookback-card lbc-action-row button.alert");

  async function expectLinkApplied(page: Page): Promise<void> {
    await expect(cams(page).nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await recState(page)).recShown).toBe(false);
    await expect(pill(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => decodeURIComponent(window.location.search)),
    ).toBe("?ws=ws://fake.test");
  }

  for (const [name, t] of [
    ["without a time", null],
    ["with a time 8 days old", () => nowSeconds() - EIGHT_DAYS_S],
  ] as const) {
    test(`a cold open with cam=back_yard ${name} selects it, live, with no alert`, async ({
      page,
    }) => {
      await fakeSocket(page, {});
      await fakeHa(page);
      const time = typeof t === "function" ? `&t=${Math.floor(t())}` : "";
      await openCard(page, `&cam=back_yard${time}`);
      await expectPicture(page);
      await expectLinkApplied(page);
    });

    test(`a popstate to cam=back_yard ${name} selects it, live, with no alert`, async ({
      page,
    }) => {
      await fakeSocket(page, {});
      await fakeHa(page);
      await openCard(page, "");
      await expectPicture(page);
      const time = typeof t === "function" ? `&t=${Math.floor(t())}` : "";
      await page.evaluate((query) => {
        history.pushState(history.state, "", `?ws=ws://fake.test${query}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }, `&cam=back_yard${time}`);
      await expectLinkApplied(page);
    });
  }
});
