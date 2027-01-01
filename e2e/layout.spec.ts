import type { Locator, Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import { checkedInViewport } from "./geometry";
import {
  expectRecPicture,
  nowSeconds,
  openCard,
  recState,
  tapTime,
  timelineCanvas,
} from "./rec";

// Layout against the old card at phone, landscape, tablet and desktop sizes (see the layout plan).
// Fixture: four cameras and 32 events (preview `&cams=4&events=16`), so the card is at least
// 1300 px high. The preview's margins are removed so the card sits at x 0, y 0.

const CARD = "lookback-card";
const TOLERANCE = 2;
const EVENTS = 32;

const cardLocator = (page: Page, sel: string): Locator =>
  page.locator(`${CARD} ${sel}`);

async function layoutPage(
  page: Page,
  width: number,
  height: number,
  extra = "",
  top = 0,
): Promise<void> {
  await page.setViewportSize({ width, height });
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, `&cams=4&events=${EVENTS}${extra}`);
  await expectPicture(page);
  await expect
    .poll(() => cardLocator(page, "lbc-event-list button.tile").count(), {
      timeout: 10_000,
    })
    .toBeGreaterThanOrEqual(EVENTS);
  await page.addStyleTag({
    content: `#host { margin: ${top}px 0 0 !important; max-width: none !important; }`,
  });
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div id="spacer" style="height: 2000px"></div>',
    );
  });
  const h = await page
    .locator(CARD)
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(1300);
  // A real key press ends the opening phase, as a user's first input would; no scroll.
  await page.keyboard.press("Shift");
}

// The controls hide 3 s after the last pointer activity; moving there wakes them, as for a user.
async function wakeAndClick(page: Page, button: Locator): Promise<void> {
  const b = await button.boundingBox();
  if (!b) throw new Error("no button box");
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await button.click();
}

// Sticky checks use the same 2 px tolerance as the box checks.
function expectNear(actual: number, want: number, what: string): void {
  expect(
    Math.abs(actual - want),
    `${what}: ${actual} vs ${want}`,
  ).toBeLessThanOrEqual(TOLERANCE);
}

async function boxOf(
  page: Page,
  selector: string,
): Promise<[number, number, number, number]> {
  const b = await cardLocator(page, selector).first().boundingBox();
  if (!b) throw new Error(`no box for ${selector}`);
  return [b.x, b.y, b.width, b.height];
}

// `tols` overrides the tolerance per value index; the rest use TOLERANCE.
function expectBox(
  actual: readonly number[],
  want: readonly number[],
  what: string,
  tols: readonly number[] = [],
): void {
  actual.forEach((v, i) => {
    expect(
      Math.abs(v - (want[i] ?? 0)),
      `${what} value ${i}: ${v} vs ${want[i]}`,
    ).toBeLessThanOrEqual(tols[i] ?? TOLERANCE);
  });
}

async function isFullscreen(page: Page): Promise<boolean> {
  return page.evaluate(() => document.fullscreenElement !== null);
}

// Scale of the zoom layer: 1 when not zoomed (as zoom.spec.ts).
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

const SIZES = [
  {
    w: 390,
    h: 740,
    strip: [0, 56, 390, 86],
    picture: [0, 142, 390, 235],
    timeline: [0, 337, 390, 40],
    row: [0, 377, 390, 44],
    day: [0, 421, 390, 40],
    tile: [179, 101],
  },
  {
    w: 740,
    h: 360,
    // The card sits at its real 56 px place, as under Home Assistant; the other boxes move with it.
    top: 56,
    strip: [0, 57, 740, 135],
    picture: [0, 192, 740, 432],
    timeline: [0, 584, 740, 40],
    row: [0, 624, 740, 44],
    day: [0, 668, 740, 40],
    tile: [173, 97],
  },
  {
    w: 820,
    h: 1100,
    strip: [0, 56, 820, 127],
    picture: [0, 183, 520, 309],
    timeline: [0, 452, 520, 40],
    row: [0, 492, 520, 56],
    day: [520, 183, 300, 48],
    tile: [276, 155],
  },
  {
    w: 1440,
    h: 900,
    strip: [0, 56, 1440, 127],
    picture: [0, 183, 1140, 657],
    timeline: [0, 800, 1140, 40],
    row: [0, 840, 1140, 56],
    day: [1140, 183, 300, 48],
    tile: [276, 155],
  },
] as const;

for (const s of SIZES) {
  test(`boxes match the old card at ${s.w} x ${s.h}`, async ({ page }) => {
    await layoutPage(page, s.w, s.h, "", "top" in s ? s.top : 0);
    // The room is measured on a clock tick, so the strip may still be moving into place.
    await expect
      .poll(async () =>
        Math.abs((await boxOf(page, "lbc-camera-strip"))[1] - s.strip[1]),
      )
      .toBeLessThanOrEqual(TOLERANCE);
    expectBox(await boxOf(page, "lbc-camera-strip"), s.strip, "strip");
    expectBox(await boxOf(page, ".picture"), s.picture, "picture");
    expectBox(await boxOf(page, "lbc-timeline"), s.timeline, "timeline");
    expectBox(await boxOf(page, "lbc-action-row .x"), s.row, "action row");
    // Row rounding of the 1 px borders moves the day bar's top by up to 3 px at 740 x 360.
    expectBox(
      await boxOf(page, ".daybar"),
      s.day,
      "day bar",
      s.w === 740 ? [TOLERANCE, 3] : [],
    );
    const tile = await cardLocator(page, "lbc-event-list button.tile")
      .first()
      .boundingBox();
    if (!tile) throw new Error("no event tile");
    expect(Math.abs(tile.width - s.tile[0])).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(tile.height - s.tile[1])).toBeLessThanOrEqual(TOLERANCE);
  });
}

test("the play button is centred on the picture at 390 x 740", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  const b = await cardLocator(
    page,
    "lbc-video-controls button.play",
  ).boundingBox();
  if (!b) throw new Error("no play button");
  expect(Math.abs(b.x + b.width / 2 - 195)).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(b.y + b.height / 2 - 252)).toBeLessThanOrEqual(TOLERANCE);
});

test("the play button is centred on the picture at 820 x 1100", async ({
  page,
}) => {
  await layoutPage(page, 820, 1100);
  const b = await cardLocator(
    page,
    "lbc-video-controls button.play",
  ).boundingBox();
  if (!b) throw new Error("no play button");
  expect(Math.abs(b.x + b.width / 2 - 260)).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(b.y + b.height / 2 - 329)).toBeLessThanOrEqual(TOLERANCE);
});

test("the date button shows dd/mm/yyyy, about 102 px wide", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  const dt = cardLocator(page, "lbc-day-row button.dt");
  await expect(dt).toHaveText(/^\s*\d{2}\/\d{2}\/\d{4}\s*$/);
  const b = await dt.boundingBox();
  if (!b) throw new Error("no date button");
  expect(Math.abs(b.width - 102)).toBeLessThanOrEqual(8);
});

test("at 390 x 740 the strip, picture and day bar stick while the page scrolls", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  const firstTile = cardLocator(page, "lbc-event-list button.tile").first();
  const before = await firstTile.boundingBox();
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect
    .poll(async () => Math.abs((await boxOf(page, "lbc-camera-strip"))[1] - 56))
    .toBeLessThanOrEqual(TOLERANCE);
  expectNear((await boxOf(page, ".picture"))[1], 142, "picture top");
  expectNear((await boxOf(page, ".daybar"))[1], 421, "day bar top");
  const after = await firstTile.boundingBox();
  if (!before || !after) throw new Error("no tile box");
  expect(Math.abs(before.y - after.y - 600)).toBeLessThanOrEqual(TOLERANCE);
});

test("at 740 x 360 the picture covers the strip when the page scrolls", async ({
  page,
}) => {
  await layoutPage(page, 740, 360);
  await page.evaluate(() => window.scrollTo(0, 300));
  expect((await boxOf(page, "lbc-camera-strip"))[1] + 135).toBeLessThan(
    56 + TOLERANCE,
  );
  expectNear((await boxOf(page, ".picture"))[1], 56, "picture top");
});

test("at 1440 x 900 the picture and day bar stick on the right and left columns", async ({
  page,
}) => {
  await layoutPage(page, 1440, 900);
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect
    .poll(async () => Math.abs((await boxOf(page, "lbc-camera-strip"))[1] - 56))
    .toBeLessThanOrEqual(TOLERANCE);
  expectNear((await boxOf(page, ".picture"))[1], 183, "picture top");
  expectNear((await boxOf(page, ".daybar"))[1], 183, "day bar top");
});

test("the timeline takes the point over the picture's lower edge at 390 x 740", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  const tag = await page.evaluate(() => {
    let el: Element | null = document.elementFromPoint(60, 345);
    while (el?.shadowRoot) el = el.shadowRoot.elementFromPoint(60, 345);
    return el?.tagName.toLowerCase() ?? "";
  });
  expect(tag).toBe("canvas");
});

test("the list has no inner scroll box", async ({ page }) => {
  await layoutPage(page, 390, 740);
  const sizes = await cardLocator(page, "lbc-event-list .list").evaluate(
    (el) => ({
      scroll: el.scrollHeight,
      client: el.clientHeight,
    }),
  );
  expect(sizes.scroll).toBe(sizes.client);
});

// Item 10: the timeline on the picture takes taps and drags. Neither toggles the controls nor zooms.
test("a tap on the timeline on the picture seeks and does not zoom", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  expect((await recState(page)).recShown).toBe(true);
  expect(await scaleOf(page)).toBe(1);
});

test("a drag on the timeline on the picture changes the time and does not zoom", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  const before = (await recState(page)).time;
  const box = await timelineCanvas(page).boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const [x, y] = await checkedInViewport(
    page,
    box.x + box.width / 2,
    box.y + box.height / 2,
    "timeline drag",
  );
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs((await recState(page)).time - before), {
      timeout: 10_000,
    })
    .toBeGreaterThan(60);
  expect(await scaleOf(page)).toBe(1);
});

test("a double tap on the timeline on the picture does not zoom", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  const box = await timelineCanvas(page).boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const [x, y] = await checkedInViewport(
    page,
    box.x + box.width / 2,
    box.y + box.height / 2,
    "timeline double tap",
  );
  await page.mouse.click(x, y);
  await page.mouse.click(x, y);
  await page.waitForTimeout(400);
  expect(await scaleOf(page)).toBe(1);
});

// Item 11: the fullscreen button stays clickable where it overlaps the timeline's top.
test("the fullscreen button on the picture takes a click where it overlaps the timeline", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  const fs = cardLocator(page, "lbc-video-controls button.fullscreen");
  const tl = await cardLocator(page, "lbc-timeline").boundingBox();
  const b = await fs.boundingBox();
  if (!tl || !b) throw new Error("no box");
  expect(b.y + b.height).toBeGreaterThan(tl.y);
  await wakeAndClick(page, fs);
  await expect.poll(() => isFullscreen(page)).toBe(true);
  await page.evaluate(() => document.exitFullscreen?.());
});

// Item 12: fullscreen. The button-on-row-line check is in fullscreen.spec.ts (the fullscreen button
// sits on the row line at ... and leaves fullscreen); this test covers the rest.
test("fullscreen puts the timeline 60 px above the bottom, hides the list and shows the camera name", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  await wakeAndClick(
    page,
    cardLocator(page, "lbc-video-controls button.fullscreen"),
  );
  await expect.poll(() => isFullscreen(page)).toBe(true);
  const vh = await page.evaluate(() => window.innerHeight);
  const tl = await cardLocator(page, "lbc-timeline").boundingBox();
  if (!tl) throw new Error("no timeline box");
  expect(Math.abs(tl.y + tl.height - (vh - 60))).toBeLessThanOrEqual(TOLERANCE);
  await expect(cardLocator(page, "lbc-event-list")).toBeHidden();
  await expect(cardLocator(page, "lbc-video-controls .name")).toBeVisible();
  await page.evaluate(() => document.exitFullscreen?.());
});

test("fullscreen: after 3 s of a still mouse the controls, row, timeline and time hide", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  await wakeAndClick(
    page,
    cardLocator(page, "lbc-video-controls button.fullscreen"),
  );
  await expect.poll(() => isFullscreen(page)).toBe(true);
  await page.mouse.move(195, 300);
  await page.waitForTimeout(3500);
  await expect(cardLocator(page, "lbc-video-controls")).toHaveAttribute(
    "idle",
    "",
  );
  await expect(cardLocator(page, "lbc-timeline")).toBeHidden();
  await expect(cardLocator(page, "lbc-action-row .x")).toBeHidden();
  await expect(cardLocator(page, "lbc-video-controls .time")).toHaveCSS(
    "opacity",
    "0",
  );
  await page.evaluate(() => document.exitFullscreen?.());
});

// Item 13: normal screen. Controls and cursor hide after 3 s; timeline, time and row stay.
test("normal screen: after 3 s of a still mouse the controls hide, and the timeline, time and row stay", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  await page.mouse.move(195, 250);
  await page.waitForTimeout(3500);
  await expect(cardLocator(page, "lbc-video-controls")).toHaveAttribute(
    "idle",
    "",
  );
  await expect(cardLocator(page, "lbc-timeline")).toBeVisible();
  await expect(cardLocator(page, "lbc-video-controls .time")).toBeVisible();
  await expect(cardLocator(page, "lbc-action-row .x")).toBeVisible();
});

// Item 14: while the loading text shows, no play button. controls.spec.ts has this test:
// "while the loading text shows, the play button is not rendered".

// Item 15: at 320 x 640 the back and play touch areas (44 px, the button's ::before) do not overlap,
// and play is centred. The visible skip button is 34 px. The forward button takes no click in live;
// its recording click is covered by recordings.spec.ts "at ${width} px each centre button takes a real click in a recording".
test("at 320 x 640 the back and play touch areas are 44 px, do not overlap, and play is centred", async ({
  page,
}) => {
  await layoutPage(page, 320, 640);
  const pic = await boxOf(page, ".stage");
  await page.mouse.move(pic[0] + pic[2] / 2, pic[1] + pic[3] / 2);
  const spans = await page.evaluate(() => {
    const root = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-video-controls")?.shadowRoot;
    const play = root?.querySelector("button.play");
    if (!root || !play) throw new Error("no controls");
    const r = play.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const out: Record<string, [number, number]> = {};
    for (let x = 0; x < window.innerWidth; x++) {
      const b = root.elementFromPoint(x, y)?.closest("button");
      const key = b?.classList.contains("back")
        ? "back"
        : b?.classList.contains("play")
          ? "play"
          : "";
      if (!key) continue;
      const cur = out[key];
      out[key] = cur ? [cur[0], x] : [x, x];
    }
    return out;
  });
  const back = spans.back;
  const play = spans.play;
  if (!back || !play) throw new Error("no touch area sampled");
  // 1 px sampling slack: a run of N sampled pixels is N - 1 px wide.
  expect(back[1] - back[0] + 1 + 1).toBeGreaterThanOrEqual(44);
  expect(play[1] - play[0] + 1 + 1).toBeGreaterThanOrEqual(44);
  expect(back[1]).toBeLessThan(play[0]);
  expect(
    Math.abs((play[0] + play[1]) / 2 - (pic[0] + pic[2] / 2)),
  ).toBeLessThanOrEqual(TOLERANCE);
});

// Item 16: dialogs. Bottom sheet on a phone, centred on a desktop, two columns in landscape.
test("the calendar is a bottom sheet at 390 x 740 and centred at 1440 x 900", async ({
  page,
}) => {
  await layoutPage(page, 390, 740);
  await cardLocator(page, "lbc-day-row button.dt").click();
  const sheet = page.locator(`${CARD} dialog[open]`);
  await expect(sheet).toBeVisible();
  const phone = await sheet.boundingBox();
  if (!phone) throw new Error("no dialog box");
  expect(Math.abs(phone.y + phone.height - 740)).toBeLessThanOrEqual(TOLERANCE);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  await cardLocator(page, "lbc-day-row button.dt").click();
  await expect(sheet).toBeVisible();
  const desk = await sheet.boundingBox();
  if (!desk) throw new Error("no dialog box");
  expect(Math.abs(desk.x + desk.width / 2 - 720)).toBeLessThanOrEqual(
    TOLERANCE,
  );
  expect(Math.abs(desk.y + desk.height / 2 - 450)).toBeLessThanOrEqual(
    TOLERANCE,
  );
});

test("the photo dialog has two columns in landscape at 740 x 360", async ({
  page,
}) => {
  await layoutPage(page, 740, 360);
  await cardLocator(page, "lbc-action-row button.photo").click();
  const dialog = page.locator(`${CARD} dialog[open]`);
  await expect(dialog).toBeVisible();
  const cols = await dialog.evaluate(
    (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
  );
  expect(cols).toBe(2);
});

// Item 7: following the playing event. The preview's `&played=N` puts events N s apart from where
// the test's recording starts playing. The scroll is set, and the hand is counted, before the wait,
// so each next change is judged against the 8 s pause. onTile returns "" with no tile on.
async function onTile(page: Page): Promise<string> {
  const t = cardLocator(page, "lbc-event-list .tile.on");
  if ((await t.count()) === 0) return "";
  return (await t.first().textContent()) ?? "";
}

async function startPlaying(page: Page): Promise<void> {
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
}

// The tap's own smooth scroll may still run, so repeat until the page stays at y.
async function settleAt(page: Page, y: number): Promise<void> {
  await expect(async () => {
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
  }).toPass({ timeout: 5_000 });
}

test("following the event does not scroll the page when the card is off screen", async ({
  page,
}) => {
  await layoutPage(page, 390, 740, "&played=12");
  await startPlaying(page);
  const h = await page
    .locator(CARD)
    .first()
    .evaluate((el) => el.getBoundingClientRect().height);
  const at = Math.ceil(h) + 50;
  await settleAt(page, at);
  await page.waitForTimeout(8500);
  const before = await onTile(page);
  await expect.poll(() => onTile(page), { timeout: 20_000 }).not.toBe(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(at);
});

test("following the event scrolls the page when part of the card is on screen", async ({
  page,
}) => {
  await layoutPage(page, 390, 740, "&played=12");
  await startPlaying(page);
  await settleAt(page, 300);
  await page.waitForTimeout(8500);
  const before = await onTile(page);
  await expect.poll(() => onTile(page), { timeout: 20_000 }).not.toBe(before);
  await expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 5_000 })
    .toBeGreaterThan(300);
});

test("following the event does not scroll the page within 8 s of a wheel", async ({
  page,
}) => {
  await layoutPage(page, 390, 740, "&played=4");
  await startPlaying(page);
  await settleAt(page, 300);
  await page.mouse.move(195, 600);
  // Firefox sends no wheel event for a zero delta, so a step out and back.
  await page.mouse.wheel(0, 1);
  await page.mouse.wheel(0, -1);
  const before = await onTile(page);
  // Events are 4 s apart, so a change comes inside the 8 s after the wheel.
  await expect.poll(() => onTile(page), { timeout: 8_000 }).not.toBe(before);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(300);
});
