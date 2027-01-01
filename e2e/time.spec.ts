import type { Locator, Page } from "@playwright/test";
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

// The shown time label and the time in file names (fake socket and fake HA, see fake-ha.ts).
// Label format: `dd/mm  hh:mm:ss`, local time, no year.

const label = (page: Page): Locator =>
  page.locator("lookback-card lbc-video-controls .time");

// Epoch seconds of a label, read in the year of `nowS`.
function labelTime(text: string, nowS: number): number {
  const m = /(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!m) throw new Error(`not a time label: ${text}`);
  const year = new Date(nowS * 1000).getFullYear();
  const [, dd, mm, hh, mi, ss] = m.map(Number);
  return new Date(year, (mm ?? 1) - 1, dd, hh, mi, ss).getTime() / 1000;
}

async function shownLabelTime(page: Page): Promise<number> {
  const text = (await label(page).textContent()) ?? "";
  return labelTime(text, nowSeconds());
}

// Makes `currentTime` on the element read `offset` seconds less than the media element reports.
async function offsetRead(
  page: Page,
  selector: string,
  offset: number,
): Promise<void> {
  await page.evaluate(
    ([sel, off]) => {
      const root = document.querySelector("lookback-card")?.shadowRoot;
      const v = root?.querySelector(sel);
      if (!(v instanceof HTMLVideoElement)) throw new Error("no video");
      const d = Object.getOwnPropertyDescriptor(
        HTMLMediaElement.prototype,
        "currentTime",
      );
      if (!d?.get || !d.set) throw new Error("no currentTime");
      Object.defineProperty(v, "currentTime", {
        configurable: true,
        get(this: HTMLVideoElement) {
          return (d.get as () => number).call(this) - off;
        },
        set(this: HTMLVideoElement, x: number) {
          (d.set as (x: number) => void).call(this, x);
        },
      });
    },
    [selector, offset] as const,
  );
}

// The first seek of the recording video lands `seconds` late; later seeks are exact.
async function lateFirstSeek(page: Page, seconds: number): Promise<void> {
  await page.evaluate((late) => {
    const root = document.querySelector("lookback-card")?.shadowRoot;
    const v = root?.querySelector("video.rec");
    if (!(v instanceof HTMLVideoElement)) throw new Error("no rec video");
    const d = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      "currentTime",
    );
    if (!d?.get || !d.set) throw new Error("no currentTime");
    let first = true;
    Object.defineProperty(v, "currentTime", {
      configurable: true,
      get(this: HTMLVideoElement) {
        return (d.get as () => number).call(this);
      },
      set(this: HTMLVideoElement, x: number) {
        const target = first ? x + late : x;
        first = false;
        (d.set as (x: number) => void).call(this, target);
      },
    });
  }, seconds);
}

// Far seeks land `late` s late, nudges are exact; reads stay true, as hls.js reads them too.
async function lateFarSeeks(
  page: Page,
  selector: string,
  late: number,
): Promise<void> {
  await page.evaluate(
    ([sel, by]) => {
      const root = document.querySelector("lookback-card")?.shadowRoot;
      const v = root?.querySelector(sel);
      if (!(v instanceof HTMLVideoElement)) throw new Error("no video");
      const d = Object.getOwnPropertyDescriptor(
        HTMLMediaElement.prototype,
        "currentTime",
      );
      if (!d?.get || !d.set) throw new Error("no currentTime");
      Object.defineProperty(v, "currentTime", {
        configurable: true,
        get(this: HTMLVideoElement) {
          return (d.get as () => number).call(this);
        },
        set(this: HTMLVideoElement, x: number) {
          const now = (d.get as () => number).call(this);
          const target = Math.abs(x - now) > 5 ? x + by : x;
          (d.set as (x: number) => void).call(this, target);
        },
      });
    },
    [selector, late] as const,
  );
}

test("the time label shows in live", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(label(page)).toBeVisible();
  expect(
    Math.abs((await shownLabelTime(page)) - (nowSeconds() - 0.5)),
  ).toBeLessThanOrEqual(5);
});

// Pace thresholds (src/live/pace.ts): the rate changes above target + 0.8 s (2.3 s on HD), a seek
// comes above target + 4 s (5.5 s), a reconnect above 10 s. 1.5 s stays below the seek and reconnect
// limits, so the element is kept; the label still moves by the offset.
const LAG_OFFSET_S = 1.5;

test("a live label that reads 1.5 s behind the picture follows it, on the same element", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const v = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("video.slot.shown");
    if (v instanceof HTMLElement) v.dataset.lagTag = "kept";
  });
  await offsetRead(page, "video.slot.shown", LAG_OFFSET_S);
  // The label, the wall clock and the buffer gap are read in one evaluate, so they match.
  // The gap includes the normal buffer, not only the offset. The label shows whole seconds,
  // and the lag adds up to 0.4 s, so the tolerance is 1.5 s.
  await expect
    .poll(
      async () => {
        const s = await page.evaluate(() => {
          const root = document.querySelector("lookback-card")?.shadowRoot;
          const text =
            root
              ?.querySelector("lbc-video-controls")
              ?.shadowRoot?.querySelector(".time")?.textContent ?? "";
          const v = root?.querySelector("video.slot.shown");
          if (!(v instanceof HTMLVideoElement))
            throw new Error("no shown video");
          const b = v.buffered;
          const end = b.length > 0 ? b.end(b.length - 1) : v.currentTime;
          return { text, now: Date.now() / 1000, gap: end - v.currentTime };
        });
        const shown = labelTime(s.text, s.now);
        return Math.abs(shown - (s.now - 0.5 - s.gap));
      },
      { timeout: 4_000 },
    )
    .toBeLessThanOrEqual(1.5);
  await expect(
    page.locator('lookback-card video.slot.shown[data-lag-tag="kept"]'),
  ).toHaveCount(1);
});

test("the live label stands still while paused", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.locator("lookback-card lbc-video-controls button.play").click();
  const before = await label(page).textContent();
  await page.waitForTimeout(3000);
  expect(await label(page).textContent()).toBe(before);
});

test("a recording whose first seek lands 10 s late keeps the wanted time, then plays on from it", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await lateFirstSeek(page, 10);
  const wanted = await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  expect(Math.abs((await shownLabelTime(page)) - wanted)).toBeLessThanOrEqual(
    2,
  );
  await page.waitForTimeout(3000);
  const later = await shownLabelTime(page);
  expect(later).toBeLessThan(wanted + 10 - 2);
});

test("when the video is always 10 s off, the label shows the actual position after 3 s", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await lateFarSeeks(page, "video.rec", 10);
  const wanted = await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await page.waitForTimeout(3000);
  const actual = (await recState(page)).time;
  expect(actual - wanted).toBeGreaterThan(6);
  expect(Math.abs((await shownLabelTime(page)) - actual)).toBeLessThanOrEqual(
    2,
  );
});

test("the photo file name carries the label's time", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const shownAt = await shownLabelTime(page);
  await page.locator("lookback-card lbc-action-row button.photo").click();
  const download = page.waitForEvent("download");
  await page
    .locator("lookback-card lbc-photo-dialog .act button.primary")
    .click();
  const name = (await download).suggestedFilename();
  const m = /_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\./.exec(name);
  if (!m) throw new Error(`no time in ${name}`);
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const photoAt = new Date(y ?? 0, (mo ?? 1) - 1, d, h, mi, s).getTime() / 1000;
  expect(Math.abs(photoAt - shownAt)).toBeLessThanOrEqual(1);
});

test("the readout is off by default and on with debug: true, with no address in it", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(page.locator("lookback-card lbc-debug")).toHaveCount(0);
  await openCard(page, "&single=1&debug=1");
  await expectPicture(page);
  const readout = page.locator("lookback-card lbc-debug");
  await expect(readout).toContainText("mode live");
  await expect(readout).toContainText("engine mse");
  await expect(readout).toContainText("label ");
  expect((await readout.textContent()) ?? "").not.toContain("://");
});

test("the readout shows in a recording", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1&debug=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  const readout = page.locator("lookback-card lbc-debug");
  await expect(readout).toContainText("mode rec");
  await expect(readout).toContainText("engine hls");
});

test("debug turned on by a later setConfig shows the readout", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.evaluate(() => {
    const card = document.querySelector("lookback-card") as unknown as {
      setConfig(c: object): void;
    };
    card.setConfig({
      type: "custom:lookback-card",
      camera: "front_door",
      entity: "camera.front_door",
      debug: true,
    });
  });
  const readout = page.locator("lookback-card lbc-debug");
  await expect(readout).toContainText("mode live");
});
