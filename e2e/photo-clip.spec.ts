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
  tapTime,
} from "./rec";

// Photo and clip: the dialogs, file names, range, download and the playback after close.
// Chromium here saves files through a link, so no share sheet is used unless a test stubs navigator.canShare.

const FILE_RE = /^front_door_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.jpg$/;
const photoButton = (page: Page): Locator =>
  page.locator("lookback-card lbc-action-row button.photo");
const clipButton = (page: Page): Locator =>
  page.locator("lookback-card lbc-action-row button.clip");
const photoDialog = (page: Page): Locator =>
  page.locator("lookback-card lbc-photo-dialog dialog[open]");
const clipDialog = (page: Page): Locator =>
  page.locator("lookback-card lbc-clip-dialog dialog[open]");
// Single-camera preview: the dialog headers show the friendly_name of camera.front_door.
const CAMERA_NAME = "Front door";

async function recording(page: Page): Promise<void> {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
}

test("a photo in live opens the dialog with caption and a file name, and downloads", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await photoButton(page).click();
  await expect(photoDialog(page)).toBeVisible();
  await expect(
    page.locator("lookback-card lbc-photo-dialog span.tt"),
  ).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
  await expect(
    page.locator("lookback-card lbc-photo-dialog span.nm"),
  ).toHaveText(`· ${CAMERA_NAME}`);
  const download = page.waitForEvent("download");
  await page
    .locator("lookback-card lbc-photo-dialog .act button.primary")
    .click();
  expect((await download).suggestedFilename()).toMatch(FILE_RE);
});

test("a photo in a recording is taken at the playhead", async ({ page }) => {
  await recording(page);
  const at = await shownWallTime(page);
  await photoButton(page).click();
  await expect(photoDialog(page)).toBeVisible();
  const caption = await page
    .locator("lookback-card lbc-photo-dialog span.tt")
    .textContent();
  const d = new Date(at * 1000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  // Same minute as the playhead when the dialog opened.
  expect(caption).toContain(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
});

test("a photo with no frame says so", async ({ page }) => {
  await fakeSocket(page, { silent: true });
  await fakeHa(page);
  await openCard(page, "&single=1");
  await photoButton(page).click();
  await expect(hintText(page)).toHaveText("Chưa có hình để chụp");
  await expect(photoDialog(page)).toHaveCount(0);
});

test("the photo dialog has no hold hint, even where sharing is offered", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => true,
    });
  });
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await photoButton(page).click();
  await expect(photoDialog(page)).toBeVisible();
  await expect(
    page.locator("lookback-card lbc-photo-dialog").getByText("nhấn giữ"),
  ).toHaveCount(0);
});

test("the clip play button shows pause while the preview plays, and play again after pause", async ({
  page,
}) => {
  await recording(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  // Needs the fake preview to load; if it cannot play, this test fails at the enabled check.
  const play = page.locator("lookback-card lbc-clip-dialog button.pvplay");
  await expect(play).toBeEnabled();
  await expect(play).toHaveAttribute("aria-label", "Phát");
  const playIcon = await play.locator("path").getAttribute("d");
  await play.click();
  await expect(play).toHaveAttribute("aria-label", "Dừng");
  expect(await play.locator("path").getAttribute("d")).not.toBe(playIcon);
  await play.click();
  await expect(play).toHaveAttribute("aria-label", "Phát");
  expect(await play.locator("path").getAttribute("d")).toBe(playIcon);
});

const oneSecondStarts = (ha: { vod: { ra: number; rb: number }[] }) =>
  ha.vod.filter((v) => v.rb - v.ra === 1).map((v) => v.ra);

test("the clip strip takes eight pictures, each from a one-second VOD, and no preview file", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await fakeSocket(page, {});
  const ha = await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await expect
    .poll(() => oneSecondStarts(ha).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(8);
  expect(requests.some((u) => u.includes("/preview/"))).toBe(false);
});

test("panning the clip strip asks only for seconds not asked before", async ({
  page,
}) => {
  await fakeSocket(page, {});
  const ha = await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await expect
    .poll(() => oneSecondStarts(ha).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(8);
  const before = oneSecondStarts(ha).length;
  const strip = page.locator(
    "lookback-card lbc-clip-dialog lbc-clip-strip canvas",
  );
  const box = await strip.boundingBox();
  if (!box) throw new Error("no strip canvas box");
  // Above the bar, where a press pans the window.
  const y = box.y + 20;
  await page.mouse.move(box.x + 6, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 66, y, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(() => oneSecondStarts(ha).length, { timeout: 30_000 })
    .toBeGreaterThan(before);
  const starts = oneSecondStarts(ha);
  expect(new Set(starts).size).toBe(starts.length);
});

test("a failing picture slot leaves the other seven, and it is tried once more", async ({
  page,
}) => {
  await fakeSocket(page, {});
  const ha = await fakeHa(page, { brokenSeconds: 1 });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await expect
    .poll(
      () =>
        new Set(
          ha.vod
            .filter((v) => v.rb - v.ra === 1 && v.status === 200)
            .map((v) => v.ra),
        ).size,
      { timeout: 60_000 },
    )
    .toBe(7);
  const broken = ha.vod.find((v) => v.rb - v.ra === 1 && v.status === 500);
  if (!broken) throw new Error("no failing one-second request");
  expect(
    ha.vod.some(
      (v) => v.rb - v.ra === 1 && v.status === 200 && v.ra === broken.ra,
    ),
  ).toBe(false);
  expect(
    ha.vod.filter((v) => v.ra === broken.ra && v.rb - v.ra === 1).length,
  ).toBeGreaterThanOrEqual(2);
});

test("in the clip strip, 0.04 s between files draws no grey and a 60 s hole does", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page, { files: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 300);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  const strip = page.locator("lookback-card lbc-clip-dialog lbc-clip-strip");
  await expect
    .poll(() => strip.evaluate((el) => Reflect.get(el, "loaded") !== null), {
      timeout: 15_000,
    })
    .toBe(true);
  // Wall-clock ages in seconds: the hole sits 320 to 380 s ago, the files 230 to 300 s ago.
  const grey = await strip.evaluate((el) => {
    const canvas = el.shadowRoot?.querySelector("canvas");
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return null;
    const w0 = Number(Reflect.get(el, "w0"));
    const w1 = Number(Reflect.get(el, "w1"));
    const r = devicePixelRatio || 1;
    const now = Date.now() / 1000;
    const isGrey = (ago: number): boolean => {
      const x = ((now - ago - w0) / (w1 - w0)) * canvas.clientWidth;
      const [R, G, B] = ctx.getImageData(
        Math.round(x * r),
        Math.round(10 * r),
        1,
        1,
      ).data;
      return (
        R !== undefined &&
        G !== undefined &&
        B !== undefined &&
        Math.abs(R - G) < 4 &&
        Math.abs(G - B) < 4 &&
        R >= 70 &&
        R <= 120
      );
    };
    const files: boolean[] = [];
    for (let ago = 230; ago <= 300; ago += 1) files.push(isGrey(ago));
    const hole: boolean[] = [];
    for (let ago = 330; ago <= 370; ago += 1) hole.push(isGrey(ago));
    return {
      holeGrey: hole.filter(Boolean).length,
      holeSamples: hole.length,
      anyFileGrey: files.some(Boolean),
    };
  });
  if (!grey) throw new Error("no strip canvas");
  expect(grey.anyFileGrey).toBe(false);
  // Most samples, not all: a light diagonal line can fall on one pixel.
  expect(grey.holeGrey).toBeGreaterThanOrEqual(
    Math.floor(grey.holeSamples * 0.8),
  );
});

test("the clip button is disabled in live", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(clipButton(page)).toBeDisabled();
});

test("a clip in a recording opens with the range and closes back to the playhead", async ({
  page,
}) => {
  await recording(page);
  const before = await shownWallTime(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  const times = page.locator("lookback-card lbc-clip-dialog .tt");
  await expect(times).toHaveCount(2);
  await expect(
    page.locator("lookback-card lbc-clip-dialog span.nm"),
  ).toHaveText(`· ${CAMERA_NAME}`);
  const close = page.locator("lookback-card lbc-clip-dialog button.x");
  await close.click();
  await expect(clipDialog(page)).toHaveCount(0);
  await expectRecPicture(page);
  expect(Math.abs((await shownWallTime(page)) - before)).toBeLessThanOrEqual(3);
  expect((await recState(page)).recShown).toBe(true);
});

test("a clip download that fails shows the HTTP status", async ({ page }) => {
  await page.addInitScript(() => {
    // Forces the fetch path, which is the one that can fail with a status.
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () => Promise.resolve(),
    });
  });
  await recording(page);
  await page.route(/\/recording\/front_door\/start\/.*download=true/, (route) =>
    route.fulfill({
      status: 500,
      headers: { "access-control-allow-origin": "*" },
      body: "",
    }),
  );
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await page
    .locator("lookback-card lbc-clip-dialog .btn.primary")
    .last()
    .click();
  await expect(
    page.locator("lookback-card lbc-clip-dialog .dur"),
  ).toContainText("Không tải được video (HTTP 500)", { timeout: 20_000 });
});

test("a clip without share hands the file to the browser, the dialog closes", async ({
  page,
}) => {
  // Record the link the card clicks; the browser's file name comes from the reply, not from the link.
  await page.addInitScript(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      (window as { __anchor?: { download: string; href: string } }).__anchor = {
        download: this.download,
        href: this.href,
      };
      click.call(this);
    };
  });
  await recording(page);
  await page.route(/\/recording\/front_door\/start\/.*download=true/, (route) =>
    route.fulfill({
      status: 200,
      headers: {
        "access-control-allow-origin": "*",
        "content-disposition": "attachment; filename=clip.mp4",
        "content-type": "video/mp4",
      },
      body: "",
    }),
  );
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await page
    .locator("lookback-card lbc-clip-dialog .btn.primary")
    .last()
    .click();
  const link = await page.evaluate(
    () =>
      (window as { __anchor?: { download: string; href: string } }).__anchor,
  );
  expect(link?.download).toMatch(
    /^front_door_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.mp4$/,
  );
  expect(link?.href).toContain("/recording/front_door/");
  await expect(clipDialog(page)).toHaveCount(0);
});

test("a clip download can be cancelled while it runs", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () => Promise.resolve(),
    });
  });
  await recording(page);
  await page.route(
    /\/recording\/front_door\/start\/.*download=true/,
    async (route) => {
      await new Promise((r) => setTimeout(r, 3_000));
      await route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": "*" },
        body: "",
      });
    },
  );
  await clipButton(page).click();
  await clipDialog(page).waitFor();
  await page
    .locator("lookback-card lbc-clip-dialog .btn.primary")
    .last()
    .click();
  const cancel = page
    .locator("lookback-card lbc-clip-dialog .btn")
    .filter({ hasText: "Hủy" });
  await cancel.click();
  await expect(
    page.locator("lookback-card lbc-clip-dialog .dur"),
  ).not.toContainText("Đã xong");
});

test("the clip dialog opens over the fullscreen picture", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await recording(page);
  await page.locator("lookback-card button.fullscreen").first().click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document
          .querySelector("lookback-card")
          ?.shadowRoot?.querySelector(".frame")
          ?.matches(":fullscreen"),
      ),
    )
    .toBe(true);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
});

// Holds a handle at the strip edge until the window pans, then releases it.
async function holdHandleAtEdge(
  page: Page,
  handle: "start" | "end",
  ms: number,
): Promise<void> {
  const strip = page.locator(
    "lookback-card lbc-clip-dialog lbc-clip-strip canvas",
  );
  const box = await strip.boundingBox();
  if (!box) throw new Error("no strip box");
  // The 30 s range sits in a 180 s window: start at 75 s, end at 105 s.
  const x = box.x + (box.width * (handle === "start" ? 75 : 105)) / 180;
  const y = box.y + 20;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(
    handle === "start" ? box.x + 2 : box.x + box.width - 2,
    y,
    {
      steps: 5,
    },
  );
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

const downloadButton = (page: Page): Locator =>
  page.locator("lookback-card lbc-clip-dialog .btn.primary").last();
const stripHeader = (page: Page): Locator =>
  page.locator("lookback-card lbc-clip-dialog .dur");
const recordingCalls = async (
  calls: () => Promise<Record<string, unknown>[]>,
): Promise<Record<string, unknown>[]> =>
  (await calls()).filter((c) => c.type === "frigate/recordings/get");

test("a start handle held at the left edge loads the recordings of the new window", async ({
  page,
}) => {
  await fakeSocket(page, {});
  const ha = await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await expect(stripHeader(page)).not.toContainText(
    /Không có ghi hình|Có đoạn/,
  );
  const before = (await recordingCalls(ha.calls)).length;
  const startText = await page
    .locator("lookback-card lbc-clip-dialog .tt")
    .first()
    .textContent();
  await holdHandleAtEdge(page, "start", 1000);
  // No gap text while the new part is read, nor after.
  await expect(stripHeader(page)).not.toContainText(
    /Không có ghi hình|Có đoạn/,
  );
  await expect
    .poll(async () => (await recordingCalls(ha.calls)).length)
    .toBeGreaterThan(before);
  await expect(
    page.locator("lookback-card lbc-clip-dialog .tt").first(),
  ).not.toHaveText(startText ?? "");
  await expect(stripHeader(page)).not.toContainText(
    /Không có ghi hình|Có đoạn/,
  );
  await expect(downloadButton(page)).toBeEnabled();
});

test("an end handle held at the right edge loads the recordings of the new window", async ({
  page,
}) => {
  await fakeSocket(page, {});
  const ha = await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  const before = (await recordingCalls(ha.calls)).length;
  await holdHandleAtEdge(page, "end", 1000);
  await expect
    .poll(async () => (await recordingCalls(ha.calls)).length)
    .toBeGreaterThan(before);
  await expect(stripHeader(page)).not.toContainText(
    /Không có ghi hình|Có đoạn/,
  );
  await expect(downloadButton(page)).toBeEnabled();
});

test("a start handle moved into a real gap shows the gap text once read", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page, { gap: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  await holdHandleAtEdge(page, "start", 1000);
  await expect(stripHeader(page)).toContainText("Có đoạn không ghi hình", {
    timeout: 10_000,
  });
});
