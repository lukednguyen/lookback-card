import type { Locator, Page } from "@playwright/test";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";

// Fullscreen of the card, the row on the video, the menu up, and the iPhone fallback
// (see fake-socket.ts). Real waits only: video frames do not follow the fake clock.

async function openCard(page: Page, query = ""): Promise<void> {
  await page.goto(`/index.html?ws=ws://fake.test${query}`);
}

// One fullscreen button per mode: on the picture outside fullscreen, in the row in fullscreen.
const fsButton = (page: Page): Locator =>
  page.locator("lookback-card button.fullscreen");
const rowBar = (page: Page): Locator =>
  page.locator("lookback-card lbc-action-row div.x");
const rowPills = (page: Page): Locator =>
  page.locator("lookback-card lbc-action-row div.x button:not(.fullscreen)");

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(loc: Locator): Promise<Box> {
  const b = await loc.boundingBox();
  if (!b) throw new Error("no box");
  return b;
}

const centerY = (b: Box): number => b.y + b.height / 2;
const badge = (page: Page): Locator =>
  page.locator("lookback-card lbc-action-row button.quality");
const hint = (page: Page): Locator => page.locator("lookback-card span.hint");

// Any pointer move on the picture shows the controls again.
async function wake(page: Page): Promise<void> {
  const box = await page.locator("lookback-card div.stage").boundingBox();
  if (!box) throw new Error("no stage box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

async function inFullscreen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const frame = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector(".frame");
    return frame instanceof HTMLElement && frame.matches(":fullscreen");
  });
}

async function enterFullscreen(page: Page): Promise<void> {
  await wake(page);
  await fsButton(page).click();
  await expect.poll(() => inFullscreen(page)).toBe(true);
}

test("the fullscreen button enters and leaves fullscreen", async ({ page }) => {
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await enterFullscreen(page);
  await wake(page);
  await fsButton(page).click();
  await expect.poll(() => inFullscreen(page)).toBe(false);
});

for (const [width, height] of [
  [360, 740],
  [740, 360],
] as const) {
  test(`the row floats on the video at ${width} x ${height} and hides with the controls @no-firefox`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await fakeSocket(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await enterFullscreen(page);
    const bar = await rowBar(page).boundingBox();
    if (!bar) throw new Error("no row box");
    expect(bar.x).toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(width);
    // The row ends flush with the bottom stack: inside the viewport, within 8 px of its bottom.
    expect(bar.y).toBeGreaterThanOrEqual(0);
    expect(bar.y + bar.height).toBeLessThanOrEqual(height);
    expect(height - (bar.y + bar.height)).toBeLessThanOrEqual(8);
    await expect(rowBar(page)).toBeVisible();
    // The controls hide after the touch idle time, and the row with them.
    await expect(rowBar(page)).toBeHidden({ timeout: 5_000 });
  });
}

for (const [width, height] of [
  [360, 740],
  [740, 360],
  [1280, 800],
] as const) {
  test(`the fullscreen button sits on the row line at ${width} x ${height} and leaves fullscreen @no-firefox`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await fakeSocket(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await enterFullscreen(page);
    await expect(fsButton(page)).toHaveCount(1);
    // The layout settles a moment after the browser reports fullscreen.
    await expect(async () => {
      const fs = await boxOf(fsButton(page));
      const pills = await Promise.all(
        (await rowPills(page).all()).map((p) => boxOf(p)),
      );
      expect(pills).toHaveLength(4);
      for (const p of pills) {
        expect(Math.abs(centerY(p) - centerY(fs))).toBeLessThan(1);
        expect(p.x + p.width).toBeLessThanOrEqual(fs.x);
        expect(p.height).toBeCloseTo(width === 1280 ? 40 : 32, 0);
      }
      for (const b of [...pills, fs]) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(width);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height).toBeLessThanOrEqual(height);
      }
      if (width === 1280) {
        expect(fs.width).toBeCloseTo(64, 0);
        expect(fs.height).toBeCloseTo(40, 0);
      }
    }).toPass({ timeout: 3000 });
    await wake(page);
    await fsButton(page).click();
    await expect.poll(() => inFullscreen(page)).toBe(false);
  });
}

test("outside fullscreen the fullscreen button is on the picture, not in the row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(fsButton(page)).toHaveCount(1);
  await expect(
    page.locator("lookback-card div.stage button.fullscreen"),
  ).toHaveCount(1);
  await expect(
    page.locator("lookback-card lbc-action-row button.fullscreen"),
  ).toHaveCount(0);
});

test("in fullscreen the one fullscreen button is in the row", async ({
  page,
}) => {
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await enterFullscreen(page);
  await expect(fsButton(page)).toHaveCount(1);
  await expect(
    page.locator("lookback-card lbc-action-row button.fullscreen"),
  ).toHaveCount(1);
  await expect(
    page.locator("lookback-card div.stage button.fullscreen"),
  ).toHaveCount(0);
});

test.describe("touch in fullscreen", () => {
  test.use({ hasTouch: true });

  test("a touch on the hidden fullscreen button only wakes the row, fullscreen stays on", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await fakeSocket(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await enterFullscreen(page);
    // A touch makes the last pointer a touch, so the controls hide after the 5 s touch idle time.
    // The spot is picture with no control on it (as pictureSpot in controls.spec.ts); a tap on the play button would pause.
    const stage = await boxOf(page.locator("lookback-card div.stage"));
    await page.touchscreen.tap(stage.x + 40, stage.y + stage.height / 2);
    await expect(page.locator("lookback-card button.play")).toHaveAttribute(
      "data-state",
      "pause",
    );
    const row = page.locator("lookback-card lbc-action-row");
    await expect(row).toHaveAttribute("idle", "", { timeout: 7_000 });
    const fs = await boxOf(fsButton(page));
    await page.touchscreen.tap(fs.x + fs.width / 2, fs.y + fs.height / 2);
    await expect(row).not.toHaveAttribute("idle", "");
    await page.waitForTimeout(500);
    expect(await inFullscreen(page)).toBe(true);
    // The button is visible now: a second tap leaves fullscreen.
    const again = await boxOf(fsButton(page));
    await page.touchscreen.tap(
      again.x + again.width / 2,
      again.y + again.height / 2,
    );
    await expect.poll(() => inFullscreen(page)).toBe(false);
  });
});

test("the quality menu opens up in fullscreen", async ({ page }) => {
  await page.setViewportSize({ width: 1001, height: 700 });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await enterFullscreen(page);
  await wake(page);
  await badge(page).click();
  const menu = page.locator(
    "lookback-card lbc-action-row lbc-quality-menu .qm",
  );
  await expect(menu).toBeVisible();
  const m = await menu.boundingBox();
  const b = await badge(page).boundingBox();
  if (!m || !b) throw new Error("no menu or badge box");
  expect(m.y + m.height).toBeLessThanOrEqual(b.y);
});

test("without requestFullscreen the visible video goes fullscreen on iPhone", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(Element.prototype, "requestFullscreen");
    Object.defineProperty(HTMLVideoElement.prototype, "webkitEnterFullscreen", {
      configurable: true,
      value: () => {
        document.documentElement.dataset.nativeFs = "1";
      },
    });
  });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await wake(page);
  await fsButton(page).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.nativeFs))
    .toBe("1");
});

test("a refused requestFullscreen falls back to the iPhone video fullscreen", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Element.prototype, "requestFullscreen", {
      configurable: true,
      value: () => Promise.reject(new Error("refused")),
    });
    Object.defineProperty(HTMLVideoElement.prototype, "webkitEnterFullscreen", {
      configurable: true,
      value: () => {
        document.documentElement.dataset.nativeFs = "1";
      },
    });
  });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await wake(page);
  await fsButton(page).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.nativeFs))
    .toBe("1");
});

test("fullscreen on stills shows the no-video hint", async ({ page }) => {
  await fakeSocket(page, { silent: true });
  await openCard(page, "&single=1");
  await expect(hint(page)).toContainText("Kết nối chậm", { timeout: 20_000 });
  await wake(page);
  await fsButton(page).click();
  await expect(hint(page)).toHaveText(
    "Toàn màn hình chỉ dùng được khi có video",
  );
  expect(await inFullscreen(page)).toBe(false);
});
