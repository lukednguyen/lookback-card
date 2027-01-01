import type { Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import { checkedInViewport } from "./geometry";
import { expectRecPicture, nowSeconds, openCard, tapTime } from "./rec";

// Zoom on the picture: wheel, double tap, pan, and what resets it (see zoom/gestures.ts).

// Scale of the zoom layer: 1 when not zoomed.
async function scaleOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const layer = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector<HTMLElement>(".zoom");
    if (!layer) return 0;
    const t = getComputedStyle(layer).transform;
    return t === "none" ? 1 : new DOMMatrix(t).a;
  });
}

async function panOf(page: Page): Promise<[number, number]> {
  return page.evaluate(() => {
    const layer = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector<HTMLElement>(".zoom");
    if (!layer) return [0, 0];
    const t = getComputedStyle(layer).transform;
    if (t === "none") return [0, 0];
    const m = new DOMMatrix(t);
    return [m.e, m.f];
  });
}

async function pictureCentre(page: Page): Promise<[number, number]> {
  const box = await page.locator("lookback-card div.picture").boundingBox();
  if (!box) throw new Error("no picture box");
  return checkedInViewport(
    page,
    box.x + box.width / 2,
    box.y + box.height / 2,
    "picture centre",
  );
}

// A picture spot with no control on it: left of the play button, in the upper third.
async function freeSpot(page: Page): Promise<[number, number]> {
  const box = await page.locator("lookback-card div.stage").boundingBox();
  if (!box) throw new Error("no stage box");
  return checkedInViewport(
    page,
    box.x + 40,
    box.y + box.height / 3,
    "free picture spot",
  );
}

async function playCentre(page: Page): Promise<[number, number]> {
  const box = await page.locator("lookback-card button.play").boundingBox();
  if (!box) throw new Error("no play button box");
  return [box.x + box.width / 2, box.y + box.height / 2];
}

async function zoomIn(page: Page): Promise<void> {
  const [x, y] = await pictureCentre(page);
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(1);
}

test("ctrl plus wheel zooms the picture", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  expect(await scaleOf(page)).toBe(1);
  await zoomIn(page);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("a double tap zooms to 2.5 times", async ({ page }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    const [x, y] = await freeSpot(page);
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await expect.poll(() => scaleOf(page)).toBeCloseTo(2.5, 1);
  });
});

test("a drag pans a zoomed picture", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await zoomIn(page);
  const [px0, py0] = await panOf(page);
  const [x, y] = await freeSpot(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 20, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const [px, py] = await panOf(page);
      return Math.abs(px - px0) + Math.abs(py - py0);
    })
    .toBeGreaterThan(1);
});

test("a camera switch resets the zoom", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page);
  await expectPicture(page);
  await zoomIn(page);
  await page.locator("lookback-card lbc-camera-strip button.cm").nth(1).click();
  await expect.poll(() => scaleOf(page)).toBe(1);
});

test("the zoom is kept between live and a recording", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await zoomIn(page);
  const before = await scaleOf(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  expect(await scaleOf(page)).toBeCloseTo(before, 2);
  await page.locator("lookback-card button.live").click();
  await expectPicture(page);
  expect(await scaleOf(page)).toBeCloseTo(before, 2);
});

test("ctrl plus wheel over the play button zooms the picture", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const [x, y] = await playCentre(page);
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(1);
});

test("a plain wheel does not zoom", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const [x, y] = await pictureCentre(page);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -200);
  expect(await scaleOf(page)).toBe(1);
});

test("the first tap on hidden controls only wakes them, the zoom stays", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await zoomIn(page);
  const before = await scaleOf(page);
  const [x, y] = await freeSpot(page);
  await page.mouse.move(x, y);
  await expect(
    page.locator("lookback-card lbc-video-controls"),
  ).toHaveAttribute("idle", "", { timeout: 5_000 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(
    page.locator("lookback-card lbc-video-controls"),
  ).not.toHaveAttribute("idle", "");
  expect(await scaleOf(page)).toBeCloseTo(before, 2);
});
