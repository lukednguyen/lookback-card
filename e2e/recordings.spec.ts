import type { Page } from "@playwright/test";
import { fakeHa, type HaOptions } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import {
  expectRecPicture,
  hidden,
  hintText,
  nowSeconds,
  openCard,
  playButton,
  recState,
  shown,
  shownWallTime,
  tapTime,
} from "./rec";

// Recordings against the preview page: a fake socket for live, a fake HA for recordings and vod.
// Real waits only where a fake clock would not move the video.

const TAP_BACK_S = 600;
const speedBadge = (page: Page) =>
  page.locator("lookback-card lbc-action-row button.speed span.badge");
const liveButton = (page: Page) => page.locator("lookback-card button.live");

async function startRecording(page: Page): Promise<number> {
  const target = nowSeconds() - TAP_BACK_S;
  const tapped = await tapTime(page, target);
  await expectRecPicture(page);
  return tapped;
}

test("a timeline tap closes the live sockets and requests a signed vod covering the time", async ({
  page,
}) => {
  const sock = await fakeSocket(page, {});
  const ha = await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const target = await startRecording(page);
  await expect.poll(() => sock.closed, { timeout: 5_000 }).toBeGreaterThan(0);
  await expect
    .poll(() => ha.vod.some((v) => v.ra <= target && target < v.rb))
    .toBe(true);
});

test("the picture advances and the shown time is within 2 s of the tap", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const target = await startRecording(page);
  const { recShown, time } = await recState(page);
  expect(recShown).toBe(true);
  expect(Math.abs(time - target)).toBeLessThanOrEqual(2);
});

test("a recording that returns after a hide shows the loading sign until its picture is back", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page, { vodDelayMs: 2_000 });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await startRecording(page);
  await hidden(page);
  await page.waitForTimeout(1_000);
  await shown(page);
  await expect(page.locator("lookback-card span.loading")).toBeVisible();
  await expectRecPicture(page);
  expect((await recState(page)).recShown).toBe(true);
});

test("while the recording loads there is no play button", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page, { vodDelayMs: 2_000 });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - TAP_BACK_S);
  await expect(page.locator("lookback-card span.loading")).toBeVisible();
  await expect(playButton(page)).toHaveCount(0);
  await expectRecPicture(page);
  await expect(playButton(page)).toHaveCount(1);
});

test("Trực tiếp returns to live on the same two live videos", async ({
  page,
}) => {
  const sock = await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await startRecording(page);
  const urls = sock.urls.length;
  await liveButton(page).click();
  await expect
    .poll(() => sock.urls.length, { timeout: 10_000 })
    .toBeGreaterThan(urls);
  await expectPicture(page);
  const { recShown } = await recState(page);
  expect(recShown).toBe(false);
  const slots = await page.evaluate(
    () =>
      document
        .querySelector("lookback-card")
        ?.shadowRoot?.querySelectorAll("video.slot").length ?? 0,
  );
  expect(slots).toBe(2);
});

test("speed cycles 1x, 2x, 4x, 8x and back to 1x", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await startRecording(page);
  await expect(speedBadge(page)).toHaveText("1x");
  for (const next of ["2x", "4x", "8x", "1x"]) {
    await page.locator("lookback-card lbc-action-row button.speed").click();
    await expect(speedBadge(page)).toHaveText(next);
  }
  await page.locator("lookback-card lbc-action-row button.speed").click();
  await expect(speedBadge(page)).toHaveText("2x");
  const rate = await page.evaluate(() => {
    const v = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("video.rec");
    return v instanceof HTMLVideoElement ? v.playbackRate : 0;
  });
  expect(rate).toBe(2);
});

test("skip back and forward move the shown time by 10 s", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await startRecording(page);
  // Paused, so the time does not move while the test reads it.
  await playButton(page).click();
  await expect(playButton(page)).toHaveAttribute("data-state", "play");
  const before = await shownWallTime(page);
  await page.locator("lookback-card button.skip.back").click();
  await expect
    .poll(async () => Math.abs((await shownWallTime(page)) - (before - 10)))
    .toBeLessThanOrEqual(2);
  const back = await shownWallTime(page);
  await page.locator("lookback-card button.skip.fwd").click();
  await expect
    .poll(async () => Math.abs((await shownWallTime(page)) - (back + 10)))
    .toBeLessThanOrEqual(2);
});

test("a tap in a gap jumps to the nearest recording and says so", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page, { gap: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  // The gap runs from 900 s to 700 s ago; 760 s ago is inside it, nearest to the 700 s edge.
  const tapped = nowSeconds();
  await tapTime(page, tapped - 760);
  await expect(hintText(page)).toHaveText(
    /Không có ghi hình lúc \d\d:\d\d(:\d\d)?, phát từ \d\d:\d\d(:\d\d)?/,
  );
  await expectRecPicture(page);
  // Real wait: the notice goes about 4 s after the picture of the new place, while the video plays.
  await expect(hintText(page)).not.toContainText("Không có ghi hình", {
    timeout: 6_000,
  });
  await expect
    .poll(async () => {
      const time = await shownWallTime(page);
      return time >= tapped - 702 && time <= tapped - 690;
    })
    .toBe(true);
});

test("with no recordings the card says so", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page, { empty: true });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - TAP_BACK_S);
  await expect(hintText(page)).toHaveText("Không có ghi hình lúc này");
});

test("a 401 on the vod leads to one re-sign and the picture comes back", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await fakeSocket(page, {});
  const ha = await fakeHa(page, { vodUnauthorized: 1 });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - TAP_BACK_S);
  // The re-sign waits 60 s after the first signing (hls-source RESIGN_MS).
  await expect
    .poll(() => ha.vod.length, { timeout: 90_000 })
    .toBeGreaterThanOrEqual(2);
  expect(ha.vod.map((v) => v.status)).toEqual([401, 200]);
  await expectRecPicture(page);
});

test("a failed recordings call shows Thử lại, and it works", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page, { windowFailures: 1 });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - TAP_BACK_S);
  await expect(hintText(page)).toHaveText("Không mở được đoạn này.");
  const retry = page.locator("lookback-card button.retry");
  await expect(retry).toHaveText("Thử lại");
  await retry.click();
  await expectRecPicture(page);
  await expect(retry).toHaveCount(0);
});

test("hide and show keep the recording, at the same time", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const target = await startRecording(page);
  await hidden(page);
  await page.waitForTimeout(1_000);
  await shown(page);
  await expectRecPicture(page);
  expect(Math.abs((await shownWallTime(page)) - target)).toBeLessThanOrEqual(
    15,
  );
});

test("a pause survives hide and show", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await startRecording(page);
  await playButton(page).click();
  await expect(playButton(page)).toHaveAttribute("data-state", "play");
  await hidden(page);
  await page.waitForTimeout(1_000);
  await shown(page);
  await expect(playButton(page)).toHaveAttribute("data-state", "play");
  expect((await recState(page)).recShown).toBe(true);
});

test("switching camera goes live", async ({ page }) => {
  const sock = await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page);
  await expectPicture(page);
  await startRecording(page);
  const urls = sock.urls.length;
  await page.locator("lookback-card lbc-camera-strip button.cm").nth(1).click();
  await expect
    .poll(() => sock.urls.length, { timeout: 10_000 })
    .toBeGreaterThan(urls);
  await expect((await recState(page)).recShown).toBe(false);
});

test("failing recordings calls never disturb the live picture", async ({
  page,
}) => {
  const opts: HaOptions = { windowFailures: 99, summaryFail: true };
  await fakeSocket(page, {});
  await fakeHa(page, opts);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expectPicture(page);
  expect((await recState(page)).recShown).toBe(false);
});

async function hitClass(page: Page, x: number, y: number): Promise<string> {
  return page.evaluate(
    ({ px, py }) => {
      let el: Element | null = document.elementFromPoint(px, py);
      while (el?.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(px, py);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el?.closest("button")?.className ?? "";
    },
    { px: x, py: y },
  );
}

for (const width of [360, 390, 700, 1280]) {
  test(`at ${width} px each centre button takes a real click in a recording`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await startRecording(page);
    const centre = async (sel: string): Promise<[number, number]> => {
      const box = await page
        .locator(`lookback-card lbc-video-controls ${sel}`)
        .boundingBox();
      if (!box) throw new Error(`no box for ${sel}`);
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    for (const [sel, cls] of [
      ["button.skip.back", "skip back"],
      ["button.play", "play"],
      ["button.skip.fwd", "skip fwd"],
    ] as const) {
      const [x, y] = await centre(sel);
      expect(await hitClass(page, x, y)).toContain(cls);
    }
    // The three buttons do not overlap, and play is centred on the picture.
    const boxes = await Promise.all(
      ["button.skip.back", "button.play", "button.skip.fwd"].map((sel) =>
        page
          .locator(`lookback-card lbc-video-controls ${sel}`)
          .boundingBox()
          .then((b) => {
            if (!b) throw new Error(`no box for ${sel}`);
            return b;
          }),
      ),
    );
    for (let i = 1; i < boxes.length; i++) {
      const prev = boxes[i - 1];
      const cur = boxes[i];
      if (!prev || !cur) throw new Error("missing box");
      expect(prev.x + prev.width).toBeLessThanOrEqual(cur.x);
    }
    const stage = await page.locator("lookback-card div.stage").boundingBox();
    const playBox = boxes[1];
    if (!stage || !playBox) throw new Error("no stage or play box");
    expect(
      Math.abs(playBox.x + playBox.width / 2 - (stage.x + stage.width / 2)),
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(playBox.y + playBox.height / 2 - (stage.y + stage.height / 2)),
    ).toBeLessThanOrEqual(1.5);
    const play = playButton(page);
    await expect(play).toHaveAttribute("data-state", "pause");
    const [px, py] = await centre("button.play");
    await page.mouse.click(px, py);
    await expect(play).toHaveAttribute("data-state", "play");
  });
}

// Going live keeps the list on the picked day, as the old card did: the date button and the tiles stay.
test("Trực tiếp from yesterday keeps the list on yesterday until a day is picked", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await startRecording(page);
  const dayRow = "lookback-card lbc-day-row";
  const dateButton = page.locator(`${dayRow} button.dt`);
  const today = (await dateButton.textContent())?.trim() ?? "";
  await page.locator(`${dayRow} button.prev`).click();
  const yesterday = (await dateButton.textContent())?.trim() ?? "";
  expect(yesterday).not.toBe(today);
  await liveButton(page).click();
  await expectPicture(page);
  expect((await recState(page)).recShown).toBe(false);
  await expect(dateButton).toHaveText(yesterday);
  await page.locator(`${dayRow} button.next`).click();
  await expect(dateButton).toHaveText(today);
});
