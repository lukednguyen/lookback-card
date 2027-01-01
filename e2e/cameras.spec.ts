import type { Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import {
  expectRecPicture,
  nowSeconds,
  openCard,
  recState,
  tapTime,
} from "./rec";

// Camera strip and switching against the fake socket (see fake-socket.ts).
// Real waits only: video frames do not follow the fake clock.

interface Updatable {
  updateComplete: Promise<boolean>;
}

const twoCameras = {
  type: "custom:lookback-card",
  cameras: [
    { camera: "front_door", entity: "camera.front_door" },
    { camera: "back_yard", entity: "camera.back_yard" },
  ],
};

async function tagSlots(page: Page): Promise<void> {
  await page.evaluate(() => {
    const slots = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelectorAll("video.slot");
    slots?.forEach((v, i) => {
      if (v instanceof HTMLElement) v.dataset.tag = `slot-${i}`;
    });
  });
}

async function slotTags(page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector("lookback-card");
    const slots = [...(card?.shadowRoot?.querySelectorAll("video.slot") ?? [])];
    const shown = card?.shadowRoot?.querySelector("video.slot.shown");
    return {
      slots: slots.map((v) => (v instanceof HTMLElement ? v.dataset.tag : "")),
      shown: shown instanceof HTMLElement ? shown.dataset.tag : null,
    };
  });
}

async function firstThumb(page: Page): Promise<string> {
  return page.evaluate(() => {
    const strip = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-camera-strip");
    const img = strip?.shadowRoot?.querySelector("img");
    return img?.getAttribute("src") ?? "";
  });
}

// Sends a new config and waits for the card and the strip to render it.
async function setConfig(page: Page, config: object): Promise<void> {
  await page.evaluate(async (cfg) => {
    const card = document.querySelector<
      HTMLElement & Updatable & { setConfig(c: object): void }
    >("lookback-card");
    if (!card) throw new Error("card missing");
    card.setConfig(cfg);
    await card.updateComplete;
    const strip = card.shadowRoot?.querySelector<HTMLElement & Updatable>(
      "lbc-camera-strip",
    );
    await strip?.updateComplete;
  }, config);
}

test("strip is hidden with one camera", async ({ page }) => {
  await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test&single=1");
  await expectPicture(page);
  await expect(page.locator("lbc-camera-strip")).toHaveCount(0);
});

test("switching requests the other stream on the same two videos", async ({
  page,
}) => {
  const state = await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test");
  await expectPicture(page);
  await tagSlots(page);
  await page.locator("lbc-camera-strip button.cm").nth(1).click();
  await expect
    .poll(() => state.urls.some((u) => u.includes("src=back_yard")), {
      timeout: 15_000,
    })
    .toBe(true);
  await expectPicture(page);
  const tags = await slotTags(page);
  expect(tags.slots).toEqual(["slot-0", "slot-1"]);
  expect(["slot-0", "slot-1"]).toContain(tags.shown);
});

const liveButtonOf = (page: Page) => page.locator("lookback-card button.live");

test("from a recording, tapping the selected camera returns to live", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page);
  await expectPicture(page);
  const tile = page.locator("lbc-camera-strip button.cm").nth(0);
  await expect(tile).toHaveAttribute("aria-pressed", "true");
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await tile.click();
  await expect(liveButtonOf(page)).toHaveAttribute("data-live", "on");
  await expect
    .poll(async () => (await recState(page)).recShown, { timeout: 10_000 })
    .toBe(false);
  await expectPicture(page);
});

test("in live, tapping the selected camera opens no new socket", async ({
  page,
}) => {
  const state = await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page);
  await expectPicture(page);
  const urls = state.urls.length;
  await page.locator("lbc-camera-strip button.cm").nth(0).click();
  // Real wait: a reconnect would open a socket within this time.
  await page.waitForTimeout(2_000);
  expect(state.urls.length).toBe(urls);
  await expect(liveButtonOf(page)).toHaveAttribute("data-live", "on");
});

test("thumbnails refresh every thumb_interval", async ({ page }) => {
  await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test&thumb=5");
  await expectPicture(page);
  const before = await firstThumb(page);
  expect(before).not.toBe("");
  await expect
    .poll(() => firstThumb(page), { timeout: 15_000 })
    .not.toBe(before);
});

test("custom instance_id appears in the signed path", async ({ page }) => {
  const state = await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test&instance=garage");
  await expect
    .poll(() => state.urls.some((u) => u.includes("/api/frigate/garage/")), {
      timeout: 15_000,
    })
    .toBe(true);
  await expectPicture(page);
});

test("identical config keeps the same socket", async ({ page }) => {
  const state = await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test");
  await expectPicture(page);
  await setConfig(page, twoCameras);
  // Real wait: a restart would open a new socket within this time.
  await page.waitForTimeout(2_000);
  expect(state.urls.length).toBe(1);
});

test("instance_id change restarts live on the same two videos", async ({
  page,
}) => {
  const state = await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test");
  await expectPicture(page);
  await tagSlots(page);
  await setConfig(page, { ...twoCameras, instance_id: "garage" });
  await expect
    .poll(() => state.urls.some((u) => u.includes("/api/frigate/garage/")), {
      timeout: 15_000,
    })
    .toBe(true);
  await expectPicture(page);
  const tags = await slotTags(page);
  expect(tags.slots).toEqual(["slot-0", "slot-1"]);
});

test("thumb_interval change refreshes thumbnails at once", async ({ page }) => {
  await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test");
  await expectPicture(page);
  const before = await firstThumb(page);
  await setConfig(page, { ...twoCameras, thumb_interval: 6 });
  // Read right after the config is rendered: only a restart refreshes the thumbnails now.
  expect(await firstThumb(page)).not.toBe(before);
});

test("a failing still on one camera does not delay the next camera's still", async ({
  page,
}) => {
  await page.route(/\/fake-front_door\.svg/, (route) => {
    void route.fulfill({ status: 404 });
  });
  await fakeSocket(page, { silent: true });
  await page.goto("/index.html?ws=ws://fake.test");
  await expect(page.locator("lookback-card span.hint")).toHaveText(
    "Chưa kết nối được camera",
    { timeout: 30_000 },
  );
  await page.locator("lbc-camera-strip button.cm").nth(1).click();
  // The 5 s retry of the failed camera must not hold back the other camera's still.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document
              .querySelector("lookback-card")
              ?.shadowRoot?.querySelector("img.still")
              ?.getAttribute("src") ?? "",
        ),
      { timeout: 2_000 },
    )
    .toContain("back_yard");
});

for (const [width, height] of [
  [390, 740],
  [1280, 800],
] as const) {
  test(`the camera strip sits above the picture and the row below it at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await fakeSocket(page);
    await page.goto("/index.html?ws=ws://fake.test");
    await expectPicture(page);
    const strip = await page.locator("lbc-camera-strip").boundingBox();
    const stage = await page.locator("lookback-card div.stage").boundingBox();
    const row = await page
      .locator("lookback-card lbc-action-row div.x")
      .boundingBox();
    if (!strip || !stage || !row) throw new Error("missing box");
    expect(strip.y + strip.height).toBeLessThanOrEqual(stage.y);
    expect(row.y).toBeGreaterThanOrEqual(stage.y + stage.height);
  });
}

test("after a camera switch the loading text shows and the play button is gone until the new camera plays", async ({
  page,
}) => {
  await fakeSocket(page, {
    streamFault: { match: "src=back_yard", mode: "silent" },
  });
  await page.goto("/index.html?ws=ws://fake.test");
  await expectPicture(page);
  await page.locator("lbc-camera-strip button.cm").nth(1).click();
  await expect(page.locator("lookback-card span.loading")).toBeVisible();
  await expect(page.locator("lookback-card button.play")).toHaveCount(0);
});
