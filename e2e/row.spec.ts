import type { Page } from "@playwright/test";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";

// Action row, sound, refused play and stills, against the preview page (see fake-socket.ts).
// Real waits only: video frames do not follow the fake clock.

interface Box {
  left: number;
  right: number;
  width: number;
  height: number;
}

async function openCard(page: Page, query = ""): Promise<void> {
  await page.goto(`/index.html?ws=ws://fake.test${query}`);
}

async function rowBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const row = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-action-row")?.shadowRoot;
    return [...(row?.querySelectorAll("button") ?? [])].map((b) => {
      const r = b.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, height: r.height };
    });
  });
}

async function hostRight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const row = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-action-row");
    return row?.getBoundingClientRect().right ?? 0;
  });
}

test("phone: four equal pills with 8 px gaps @webkit", async ({ page }) => {
  for (const width of [360, 390, 430]) {
    await page.setViewportSize({ width, height: 740 });
    await openCard(page);
    await expect.poll(async () => (await rowBoxes(page)).length).toBe(4);
    const boxes = await rowBoxes(page);
    const first = boxes[0];
    if (!first) throw new Error("no row buttons");
    for (const b of boxes) {
      expect(Math.abs(b.width - first.width)).toBeLessThan(0.5);
      expect(b.height).toBeCloseTo(32, 0);
    }
    for (let i = 1; i < boxes.length; i++) {
      const prev = boxes[i - 1];
      const cur = boxes[i];
      if (!prev || !cur) throw new Error("missing row button");
      expect(Math.abs(cur.left - prev.right - 8)).toBeLessThan(0.5);
    }
  }
});

test("wide: 64 x 40 pills, 12 px gaps, grouped left @webkit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1001, height: 700 });
  await openCard(page);
  await expect.poll(async () => (await rowBoxes(page)).length).toBe(4);
  const boxes = await rowBoxes(page);
  for (const b of boxes) {
    expect(b.width).toBeCloseTo(64, 0);
    expect(b.height).toBeCloseTo(40, 0);
  }
  for (let i = 1; i < boxes.length; i++) {
    const prev = boxes[i - 1];
    const cur = boxes[i];
    if (!prev || !cur) throw new Error("missing row button");
    expect(Math.abs(cur.left - prev.right - 12)).toBeLessThan(0.5);
  }
  const last = boxes[boxes.length - 1];
  if (!last) throw new Error("no row buttons");
  expect(last.right).toBeLessThan((await hostRight(page)) / 2);
});

test("sound, quality and photo are enabled; clip is disabled in live", async ({
  page,
}) => {
  await openCard(page);
  const row = page.locator("lookback-card lbc-action-row button");
  await expect(row.nth(0)).toBeEnabled();
  await expect(row.nth(1)).toBeEnabled();
  await expect(row.nth(2)).toBeEnabled();
  await expect(row.nth(3)).toBeDisabled();
});

test("a tap 4 px above the phone pill still hits the sound button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openCard(page);
  const sound = page.locator("lookback-card lbc-action-row button.sound");
  const iconPath = () => sound.locator("path").getAttribute("d");
  const before = await iconPath();
  const box = await sound.boundingBox();
  if (!box) throw new Error("sound button has no box");
  await page.mouse.click(box.x + box.width / 2, box.y - 4);
  await expect.poll(iconPath).not.toBe(before);
});

test("sound icon follows a forced mute", async ({ page }) => {
  await fakeSocket(page);
  await openCard(page);
  await expectPicture(page);
  const sound = page.locator("lookback-card lbc-action-row button.sound");
  const iconPath = () =>
    page.evaluate(() => {
      const row = document
        .querySelector("lookback-card")
        ?.shadowRoot?.querySelector("lbc-action-row")?.shadowRoot;
      return row?.querySelector("button.sound path")?.getAttribute("d") ?? "";
    });
  const muted = await iconPath();
  await sound.click();
  const unmuted = await iconPath();
  expect(unmuted).not.toBe(muted);
  // The browser mutes the visible video by itself; the card must follow.
  await page.evaluate(() => {
    const v = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("video.slot.shown");
    if (v instanceof HTMLVideoElement) v.muted = true;
  });
  await expect(page.locator("lookback-card span.hint")).toHaveText(
    "Đã tắt tiếng",
  );
  expect(await iconPath()).toBe(muted);
});

// Refuses play() until the first click anywhere on the page.
async function refusePlayUntilClick(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const realPlay = HTMLMediaElement.prototype.play;
    const state = { tapped: false };
    document.addEventListener(
      "click",
      () => {
        state.tapped = true;
      },
      true,
    );
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!state.tapped)
        return Promise.reject(new DOMException("refused", "NotAllowedError"));
      return realPlay.call(this);
    };
  });
}

test("refused play shows our button, one tap starts the picture", async ({
  page,
}) => {
  await refusePlayUntilClick(page);
  await fakeSocket(page);
  await openCard(page);
  const play = page.locator("lookback-card button.play");
  await expect(play).toHaveAttribute("data-state", "play", { timeout: 25_000 });
  await play.click();
  await expect(play).toHaveAttribute("data-state", "pause");
  await expectPicture(page);
});

test("refused play: a tap on the sound button starts the picture and hides our button", async ({
  page,
}) => {
  await refusePlayUntilClick(page);
  await fakeSocket(page);
  await openCard(page);
  const play = page.locator("lookback-card button.play");
  await expect(play).toHaveAttribute("data-state", "play", { timeout: 25_000 });
  await page.locator("lookback-card button.sound").click();
  await expect(play).toHaveAttribute("data-state", "pause");
  await expectPicture(page);
});

test("stills: slow text while stills show", async ({ page }) => {
  await fakeSocket(page, { silent: true });
  await openCard(page);
  await expect(page.locator("lookback-card span.hint")).toHaveText(
    "Kết nối chậm, đang xem ảnh",
    { timeout: 30_000 },
  );
});

test("stills: failing still shows offline text and retries after 5 s", async ({
  page,
}) => {
  let hits = 0;
  await page.route(/\/fake-[^/]*\.svg/, (route) => {
    // Event pictures have their own retries.
    if (!route.request().url().includes("picture=1")) hits++;
    void route.fulfill({ status: 404 });
  });
  await fakeSocket(page, { silent: true });
  await openCard(page);
  const hint = page.locator("lookback-card span.hint");
  await expect(hint).toHaveText("Chưa kết nối được camera", {
    timeout: 30_000,
  });
  const seenAt = Date.now();
  const hitsAtError = hits;
  await expect
    .poll(() => hits, { timeout: 15_000 })
    .toBeGreaterThan(hitsAtError);
  expect(Date.now() - seenAt).toBeGreaterThanOrEqual(4_000);
});
