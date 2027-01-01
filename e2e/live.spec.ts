import type { Page } from "@playwright/test";
import { expectPicture, type FakeOptions, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import { hidden, playButton, shown } from "./rec";

// Live view against a fake socket (see fake-socket.ts).

async function openCard(page: Page): Promise<void> {
  await page.goto("/index.html?ws=ws://fake.test");
}

test("first picture appears", async ({ page }) => {
  await fakeSocket(page, {});
  await openCard(page);
  await expectPicture(page);
});

test("primary path closing without a message uses the fallback", async ({
  page,
}) => {
  const state = await fakeSocket(page, { failPrimary: true });
  await openCard(page);
  await expect
    .poll(() => state.urls.some((u) => u.includes("/mse/api/ws")), {
      timeout: 15_000,
    })
    .toBe(true);
  await expectPicture(page);
});

test("server close gives exactly one new socket", async ({ page }) => {
  const state = await fakeSocket(page, { closeFirstAfterMs: 2000 });
  await openCard(page);
  await expect.poll(() => state.urls.length, { timeout: 15_000 }).toBe(2);
  await expectPicture(page);
  // Real wait: video frames do not follow the fake clock, so page.clock would look like a freeze.
  await page.waitForTimeout(17_000);
  expect(state.urls.length).toBe(2);
});

test("silent socket restarts once, then shows stills", async ({ page }) => {
  const state = await fakeSocket(page, { silent: true });
  await openCard(page);
  await expect
    .poll(() => state.urls.length, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(2);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const img = document
            .querySelector("lookback-card")
            ?.shadowRoot?.querySelector("img.still");
          return img instanceof HTMLImageElement ? img.hidden : true;
        }),
      { timeout: 15_000 },
    )
    .toBe(false);
});

test("removing the card closes the socket", async ({ page }) => {
  const state = await fakeSocket(page, {});
  await openCard(page);
  await expectPicture(page);
  await page.evaluate(() => document.querySelector("lookback-card")?.remove());
  await expect.poll(() => state.closed, { timeout: 3_000 }).toBeGreaterThan(0);
});

test("same video element after a simulated hide and show", async ({ page }) => {
  const state = await fakeSocket(page, {});
  await openCard(page);
  await expectPicture(page);
  await page.evaluate(() => {
    const card = document.querySelector("lookback-card");
    const v = card?.shadowRoot?.querySelector("video.slot.shown");
    if (v instanceof HTMLElement) v.dataset.tag = "before";
  });
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1_000);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => state.urls.length, { timeout: 10_000 }).toBe(2);
  const tag = await page.evaluate(() => {
    const card = document.querySelector("lookback-card");
    const v = card?.shadowRoot?.querySelector("video.slot.shown");
    return v instanceof HTMLElement ? v.dataset.tag : null;
  });
  expect(tag).toBe("before");
});

// On load, every 50 ms: the spinner is never visible after the first presented frame, the shown
// video never goes play, pause, play, and live shows no loading text (only the spinner).
test("on load live shows the spinner only until the first frame, with no play-pause-play and no text", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const log = {
      samples: [] as { spin: boolean; frames: number; text: string }[],
      events: [] as string[],
    };
    (window as unknown as { __live: typeof log }).__live = log;
    const hooked = new WeakSet<HTMLVideoElement>();
    setInterval(() => {
      const root = document.querySelector("lookback-card")?.shadowRoot;
      const span = root?.querySelector<HTMLElement>("span.loading");
      const v = root?.querySelector<HTMLVideoElement>("video.slot.shown");
      if (!span || !v) return;
      if (!hooked.has(v)) {
        hooked.add(v);
        v.addEventListener("play", () => log.events.push("play"));
        v.addEventListener("pause", () => log.events.push("pause"));
      }
      log.samples.push({
        spin: !span.hidden && getComputedStyle(span).display !== "none",
        frames: v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0,
        text: span.textContent?.trim() ?? "",
      });
    }, 50);
  });
  await fakeSocket(page, {});
  await openCard(page);
  await expectPicture(page);
  await page.waitForTimeout(2000);
  const log = await page.evaluate(
    () =>
      (
        window as unknown as {
          __live: {
            samples: { spin: boolean; frames: number; text: string }[];
            events: string[];
          };
        }
      ).__live,
  );
  const first = log.samples.findIndex((x) => x.frames > 0);
  expect(first).toBeGreaterThanOrEqual(0);
  // One sample of slack for the render that follows the presented frame.
  const late = log.samples.slice(first + 2).filter((x) => x.spin);
  expect(late).toHaveLength(0);
  expect(log.samples.every((x) => x.text === "")).toBe(true);
  const seq = log.events.join(",");
  expect(seq.includes("play,pause,play")).toBe(false);
});

const stillLayer = (page: Page) => page.locator("lookback-card img.still");
const spinner = (page: Page) => page.locator("lookback-card span.loading");
const stillDrawn = (page: Page) =>
  page.evaluate(() => {
    const img = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("img.still");
    return img instanceof HTMLImageElement ? img.naturalWidth : 0;
  });

test("after a hide, the last frame stays on screen with the spinner while the socket is silent", async ({
  page,
}) => {
  const opts: FakeOptions = {};
  await fakeSocket(page, opts);
  await openCard(page);
  await expectPicture(page);
  opts.silent = true;
  await hidden(page);
  await page.waitForTimeout(1_000);
  await shown(page);
  await expect(stillLayer(page)).toBeVisible();
  await expect
    .poll(() => stillDrawn(page), { timeout: 5_000 })
    .toBeGreaterThan(0);
  await expect(spinner(page)).toBeVisible();
  // Frames come back: the still and the spinner go.
  opts.silent = false;
  await expect(stillLayer(page)).toBeHidden({ timeout: 25_000 });
  await expect(spinner(page)).toBeHidden();
});

test("a paused live card stays paused over a hide and show: picture stays, no spinner", async ({
  page,
}) => {
  const state = await fakeSocket(page, {});
  await openCard(page);
  await expectPicture(page);
  await playButton(page).click();
  await expect.poll(() => state.closed, { timeout: 5_000 }).toBeGreaterThan(0);
  const urls = state.urls.length;
  await hidden(page);
  await page.waitForTimeout(1_000);
  await shown(page);
  await page.waitForTimeout(2_000);
  expect(state.urls.length).toBe(urls);
  await expect(stillLayer(page)).toBeVisible();
  expect(await stillDrawn(page)).toBeGreaterThan(0);
  await expect(spinner(page)).toBeHidden();
});

// Dark teal band pixels left and right of the playhead, on a row at 60 % of the canvas (see timeline.ts draw).
async function bandPixels(
  page: Page,
): Promise<{ left: number; right: number }> {
  return page.evaluate(() => {
    const root = document.querySelector("lookback-card")?.shadowRoot;
    const canvas = root
      ?.querySelector("lbc-timeline")
      ?.shadowRoot?.querySelector("canvas");
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) throw new Error("no timeline canvas");
    const mid = Math.floor(canvas.width / 2);
    const y = Math.floor(canvas.height * 0.6);
    const px = ctx.getImageData(0, y, canvas.width, 1).data;
    const out = { left: 0, right: 0 };
    for (let x = 0; x < canvas.width; x++) {
      const r = px[x * 4] ?? 0;
      const b = px[x * 4 + 2] ?? 0;
      if (b <= 90 || r >= 60) continue;
      // 4 px slack past the playhead for rounding.
      if (x < mid - 4) out.left++;
      else if (x > mid + 4) out.right++;
    }
    return out;
  });
}

test("live with a 5 s delay: no recorded band lies right of the playhead", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await page.goto("/index.html?ws=ws://fake.test&delay=5");
  await expectPicture(page);
  await page.waitForTimeout(2_000);
  const band = await bandPixels(page);
  expect(band.left).toBeGreaterThan(0);
  expect(band.right).toBe(0);
});

test("live paused for 20 s: recorded band lies right of the playhead", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await page.goto("/index.html?ws=ws://fake.test&delay=5");
  await expectPicture(page);
  await playButton(page).click();
  // Real wait, polled: the paused picture falls 10 s or more behind the wall clock less the delay
  // after about 10 s, and the band then shows past the playhead at about 4 px per 30 s at 430 px.
  await expect
    .poll(async () => (await bandPixels(page)).right, {
      timeout: 45_000,
      intervals: [1_000],
    })
    .toBeGreaterThan(0);
  expect((await bandPixels(page)).left).toBeGreaterThan(0);
});
