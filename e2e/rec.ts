import { expect, type Locator, type Page } from "@playwright/test";
import { timeAtX, xOf } from "../src/ui/timeline-math";
import { checkedInViewport } from "./geometry";

// Shared helpers for the recording specs: the fake socket and fake HA are set up by each spec.
// The timeline shows 1800 s across its width, centred on the shown time (as lbc-timeline).
export const SPAN_S = 1800;

export async function openCard(page: Page, query = ""): Promise<void> {
  await page.goto(`/index.html?ws=ws://fake.test${query}`);
}

export interface RecState {
  recShown: boolean;
  recTime: number;
  time: number;
}

// The recording video and the timeline's time, read in one call.
export async function recState(page: Page): Promise<RecState> {
  return page.evaluate(() => {
    const root = document.querySelector("lookback-card")?.shadowRoot;
    const rec = root?.querySelector("video.rec");
    const tl = root?.querySelector("lbc-timeline");
    const time = tl instanceof HTMLElement ? Reflect.get(tl, "time") : 0;
    return {
      recShown: rec instanceof HTMLVideoElement && !rec.hidden,
      recTime: rec instanceof HTMLVideoElement ? rec.currentTime : 0,
      time: typeof time === "number" ? time : 0,
    };
  });
}

export async function shownWallTime(page: Page): Promise<number> {
  return (await recState(page)).time;
}

// The recording shows a moving picture: its playhead has moved past the first frames.
export async function expectRecPicture(page: Page): Promise<void> {
  await expect
    .poll(async () => (await recState(page)).recTime, { timeout: 25_000 })
    .toBeGreaterThan(0.3);
  // The position is set before the first picture arrives, so wait for the picture too.
  await expect
    .poll(
      () =>
        page
          .locator("lookback-card video.rec")
          .evaluate((v) => (v as HTMLVideoElement).readyState),
      { timeout: 25_000 },
    )
    .toBeGreaterThanOrEqual(2);
}

export function timelineCanvas(page: Page): Locator {
  return page.locator("lookback-card lbc-timeline canvas");
}

// A tap on the timeline at wall time `target`; the timeline must show it (within 900 s of the shown time).
// Returns the wall time of the whole pixel tapped: Firefox rounds the click to whole pixels.
export async function tapTime(page: Page, target: number): Promise<number> {
  const box = await timelineCanvas(page).boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const cur = await shownWallTime(page);
  const [x, y] = await checkedInViewport(
    page,
    Math.round(box.x + xOf(target, cur, box.width, SPAN_S)),
    box.y + box.height / 2,
    "timeline tap",
  );
  await page.mouse.click(x, y);
  return timeAtX(x - box.x, cur, box.width, SPAN_S);
}

export function nowSeconds(): number {
  return Date.now() / 1000;
}

export function hidden(page: Page): Promise<void> {
  return page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

export function shown(page: Page): Promise<void> {
  return page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

export const hintText = (page: Page): Locator =>
  page.locator("lookback-card span.hint");

export const playButton = (page: Page): Locator =>
  page.locator("lookback-card button.play");
