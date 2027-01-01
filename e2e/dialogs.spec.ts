import type { Locator, Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import { expectRecPicture, nowSeconds, openCard, tapTime } from "./rec";

// Dialog boxes as the old card draws them. Sizes in px, read at the viewport given per test.
const TOL = 2;

async function expectBox(
  loc: Locator,
  size: { w?: number; h: number },
): Promise<void> {
  const box = await loc.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs((box?.height ?? 0) - size.h)).toBeLessThanOrEqual(TOL);
  if (size.w !== undefined)
    expect(Math.abs((box?.width ?? 0) - size.w)).toBeLessThanOrEqual(TOL);
}

// Buttons with a visible outline, searched through every open shadow root.
async function visibleOutlines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const walk = (root: Document | ShadowRoot | Element): void => {
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
        const s = getComputedStyle(el);
        if (
          el.localName === "button" &&
          s.outlineStyle !== "none" &&
          Number.parseFloat(s.outlineWidth) > 0
        )
          found.push(el.outerHTML.slice(0, 80));
      }
    };
    walk(document);
    return found;
  });
}

async function openLive(page: Page): Promise<void> {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
}

async function openRecording(page: Page): Promise<void> {
  await openLive(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
}

const card = "lookback-card";

test("the calendar keeps its rows and sizes and shows no focus frame on open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openRecording(page);
  await page.locator(`${card} lbc-day-row button.dt`).click();
  const picker = page.locator(`${card} lbc-date-picker dialog[open]`);
  await expect(picker).toBeVisible();
  await expectBox(picker.locator(".w").first(), { h: 44 });
  await expectBox(picker.locator(".mm"), { h: 51 });
  await expectBox(picker.locator(".wd").first(), { h: 22 });
  await expectBox(picker.locator(".cell").first(), { h: 52 });
  await expect(picker.locator(".foot")).toHaveCount(0);
  expect(await visibleOutlines(page)).toEqual([]);
});

test("the filter keeps its close row and shows no focus frame on open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openLive(page);
  await page.locator(`${card} lbc-day-row button.filter`).click();
  const filter = page.locator(`${card} lbc-event-filter dialog[open]`);
  await expect(filter).toBeVisible();
  await expectBox(filter.locator(".w").first(), { h: 44 });
  await expect(filter.locator(".foot")).toHaveCount(0);
  expect(await visibleOutlines(page)).toEqual([]);
});

test("the photo dialog keeps its box and shows the time only", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openLive(page);
  await page.locator(`${card} lbc-action-row button.photo`).click();
  const dialog = page.locator(`${card} lbc-photo-dialog dialog[open]`);
  await expect(dialog).toBeVisible();
  await expectBox(dialog, { w: 390, h: 343 });
  await expectBox(dialog.locator(".box"), { w: 366, h: 206 });
  await expect(dialog.locator(".tt")).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
  expect(await visibleOutlines(page)).toEqual([]);
});

test("the clip dialog keeps its box at 390 x 740 and at 1440 x 900", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openRecording(page);
  await page.locator(`${card} lbc-action-row button.clip`).click();
  const dialog = page.locator(`${card} lbc-clip-dialog dialog[open]`);
  await expect(dialog).toBeVisible();
  // Both times are of today, so the old card's box is 405 high; the date row would make it 455.
  await expectBox(dialog, { w: 390, h: 405 });
  await expectBox(dialog.locator(".pvbox"), { w: 366, h: 206 });
  expect(await visibleOutlines(page)).toEqual([]);
  await page.locator(`${card} lbc-clip-dialog button.x`).click();
  await expect(dialog).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(`${card} lbc-action-row button.clip`).click();
  await expect(dialog).toBeVisible();
  await expectBox(dialog, { w: 720, h: 591 });
  await expectBox(dialog.locator(".pvbox"), { w: 696, h: 392 });
});

test("a keyboard Tab shows a focus frame in an open dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openLive(page);
  await page.locator(`${card} lbc-action-row button.photo`).click();
  await expect(
    page.locator(`${card} lbc-photo-dialog dialog[open]`),
  ).toBeVisible();
  expect(await visibleOutlines(page)).toEqual([]);
  await page.keyboard.press("Tab");
  expect((await visibleOutlines(page)).length).toBeGreaterThan(0);
});

// The single-camera preview names camera.front_door "Front door" (friendly_name in preview/preview.ts).
test("the photo and clip headers show the camera's display name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openRecording(page);
  const name = "Front door";
  await page.locator(`${card} lbc-action-row button.photo`).click();
  await expect(page.locator(`${card} lbc-photo-dialog span.nm`)).toHaveText(
    `· ${name}`,
  );
  await page.locator(`${card} lbc-photo-dialog button.x`).click();
  await page.locator(`${card} lbc-action-row button.clip`).click();
  await expect(page.locator(`${card} lbc-clip-dialog span.nm`)).toHaveText(
    `· ${name}`,
  );
});

test("the photo close button sits at the right edge of the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openLive(page);
  await page.locator(`${card} lbc-action-row button.photo`).click();
  const dialog = page.locator(`${card} lbc-photo-dialog dialog[open]`);
  await expect(dialog).toBeVisible();
  const header = await dialog.locator(".w").boundingBox();
  const close = await dialog.locator("button.x").boundingBox();
  expect(header && close).toBeTruthy();
  expect(
    Math.abs(
      (close?.x ?? 0) +
        (close?.width ?? 0) -
        (header?.x ?? 0) -
        (header?.width ?? 0),
    ),
  ).toBeLessThanOrEqual(TOL);
});

test("the camera list has a 1 px divider under its row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "");
  await expectPicture(page);
  const strip = page.locator(`${card} lbc-camera-strip .pk`);
  await expect(strip).toBeVisible();
  expect(
    await strip.evaluate((el) => getComputedStyle(el).borderBottomWidth),
  ).toBe("1px");
});

test("the skip buttons show 14 px labels on a wide card", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLive(page);
  const skip = page.locator(`${card} lbc-video-controls .mid .skip.back`);
  await expect(skip).toBeVisible();
  expect(await skip.evaluate((el) => getComputedStyle(el).fontSize)).toBe(
    "14px",
  );
});

test("the live pill has a red dot in live", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "");
  await expectPicture(page);
  await expect(page.locator(`${card} button.live i`)).toHaveCSS(
    "background-color",
    "rgb(229, 57, 53)",
  );
});

// A phone is a touch device: its quality menu is the bottom sheet.
test.describe("quality sheet on a phone @no-firefox", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("the quality sheet keeps its box and shows no focus frame on open", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    await openLive(page);
    await page.locator(`${card} lbc-action-row button.quality`).click();
    const sheet = page.locator(`${card} lbc-quality-menu dialog.qd[open]`);
    await expect(sheet).toBeVisible();
    await expectBox(sheet, { w: 390, h: 172 });
    expect(await visibleOutlines(page)).toEqual([]);
  });
});
