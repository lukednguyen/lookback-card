import type { Locator, Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import {
  expectRecPicture,
  nowSeconds,
  openCard,
  recState,
  shownWallTime,
  tapTime,
} from "./rec";

// Timeline, day row, date picker and the fullscreen stack (fake socket and fake HA, see fake-ha.ts).

const DAY_S = 86400;
const timeline = (page: Page): Locator =>
  page.locator("lookback-card lbc-timeline");
const dayRow = (page: Page): Locator =>
  page.locator("lookback-card lbc-day-row");
const fsButton = (page: Page): Locator =>
  page.locator("lookback-card button.fullscreen");
const liveButton = (page: Page): Locator =>
  page.locator("lookback-card button.live");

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

// Live shows the picture 0.5 s behind the buffer's live edge less the buffered lead; the timeline
// time is read with that gap in the same evaluate, so the comparison holds at any moment.
async function liveTimeAndExpected(
  page: Page,
): Promise<{ time: number; expected: number }> {
  return page.evaluate(() => {
    const root = document.querySelector("lookback-card")?.shadowRoot;
    const tl = root?.querySelector("lbc-timeline");
    const time = tl instanceof HTMLElement ? Reflect.get(tl, "time") : 0;
    const v = root?.querySelector("video.slot.shown");
    if (!(v instanceof HTMLVideoElement)) throw new Error("no shown video");
    const b = v.buffered;
    const end = b.length > 0 ? b.end(b.length - 1) : v.currentTime;
    const gap = end - v.currentTime;
    return {
      time: typeof time === "number" ? time : 0,
      expected: Date.now() / 1000 - 0.5 - gap,
    };
  });
}

test("the timeline follows the shown time in live", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect
    .poll(async () => {
      const { time, expected } = await liveTimeAndExpected(page);
      return Math.abs(time - expected);
    })
    .toBeLessThanOrEqual(1.5);
  const { time } = await liveTimeAndExpected(page);
  expect(time).toBeLessThan(nowSeconds());
});

// The time the timeline shows, read from its property.
async function timelineTime(page: Page): Promise<number> {
  return page.evaluate(() => {
    const tl = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-timeline");
    const time = tl instanceof HTMLElement ? Reflect.get(tl, "time") : 0;
    return typeof time === "number" ? time : 0;
  });
}

test("in live, a drag moves the time and greys the live dot, and release brings both back", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(liveButton(page)).toHaveAttribute("data-live", "on");
  const box = await page
    .locator("lookback-card lbc-timeline canvas")
    .boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // To the right is the past.
  await page.mouse.move(x + 100, y, { steps: 10 });
  const first = await timelineTime(page);
  const aimed = nowSeconds() - first;
  expect(aimed).toBeGreaterThan(0.5 * (100 / box.width) * 1800);
  expect(aimed).toBeLessThan(1.5 * (100 / box.width) * 1800);
  await expect(liveButton(page)).toHaveAttribute("data-live", "off");
  await page.mouse.move(x + 120, y, { steps: 4 });
  expect(await timelineTime(page)).not.toBe(first);
  // Back to the live edge, then release.
  await page.mouse.move(x - 5, y, { steps: 10 });
  await page.mouse.up();
  await expect(liveButton(page)).toHaveAttribute("data-live", "on");
  expect(Math.abs(nowSeconds() - (await timelineTime(page)))).toBeLessThan(5);
});

test("in live, a fast flick to the right keeps the time moving after release, then a recording opens near it", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const box = await page
    .locator("lookback-card lbc-timeline canvas")
    .boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Few steps: a fast flick, so the timeline coasts after release.
  await page.mouse.move(x + 200, y, { steps: 2 });
  await page.mouse.up();
  const onRelease = await timelineTime(page);
  // To the right is the past, so the coasting time goes down.
  await expect
    .poll(() => timelineTime(page), { timeout: 5000 })
    .toBeLessThan(onRelease - 5);
  await expect(liveButton(page)).toHaveAttribute("data-live", "off");
  await expect.poll(async () => (await recState(page)).recShown).toBe(true);
  const last = await timelineTime(page);
  expect(Math.abs((await shownWallTime(page)) - last)).toBeLessThan(60);
});

// Seconds one flick past the speed cap coasts. Synthetic events fix the time between the two moves.
async function hardFlick(page: Page): Promise<number> {
  return page
    .locator("lookback-card lbc-timeline")
    .evaluate(async (tl: HTMLElement) => {
      const canvas = tl.shadowRoot?.querySelector("canvas");
      if (!canvas) throw new Error("no timeline canvas");
      // A synthetic pointer cannot be captured.
      canvas.setPointerCapture = () => {};
      const fire = (type: string, clientX: number): void => {
        canvas.dispatchEvent(
          new PointerEvent(type, { pointerId: 1, clientX, bubbles: true }),
        );
      };
      const end = new Promise<number>((done) => {
        tl.addEventListener(
          "seek",
          (e) => done(e instanceof CustomEvent ? Number(e.detail) : 0),
          { once: true },
        );
      });
      fire("pointerdown", 0);
      fire("pointermove", 10);
      await new Promise((r) => setTimeout(r, 20));
      fire("pointermove", 400);
      fire("pointerup", 400);
      const released = Number(Reflect.get(tl, "cur"));
      return released - (await end);
    });
}

test("the hardest flick covers 8 hours on a narrow and a wide card", async ({
  page,
}) => {
  const widths: number[] = [];
  for (const width of [420, 1000]) {
    await page.setViewportSize({ width, height: 700 });
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    const box = await timeline(page).boundingBox();
    if (!box) throw new Error("no timeline box");
    widths.push(box.width);
    expect(Math.abs((await hardFlick(page)) - 8 * 3600)).toBeLessThan(60);
  }
  expect(widths[1]).toBeGreaterThan((widths[0] ?? 0) * 1.5);
});

async function cursorAt(page: Page, [x, y]: [number, number]): Promise<string> {
  return page.evaluate(
    ({ px, py }) => {
      let el = document.elementFromPoint(px, py);
      while (el?.shadowRoot) {
        const inner = el.shadowRoot.elementFromPoint(px, py);
        if (!inner || inner === el) break;
        el = inner;
      }
      return el ? getComputedStyle(el).cursor : "";
    },
    { px: x, py: y },
  );
}

test("the timeline shows the hand pointer, and the grab hand only while pressed", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const box = await page
    .locator("lookback-card lbc-timeline canvas")
    .boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  expect(await cursorAt(page, [x, y])).toBe("pointer");
  await page.mouse.down();
  expect(await cursorAt(page, [x, y])).toBe("grabbing");
  await page.mouse.up();
  expect(await cursorAt(page, [x, y])).toBe("pointer");
});

test("a press that stops a coast, 100 px beside the middle, leaves the time where it stopped", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const box = await page
    .locator("lookback-card lbc-timeline canvas")
    .boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 200, y, { steps: 2 });
  await page.mouse.up();
  const onRelease = await timelineTime(page);
  await expect
    .poll(() => timelineTime(page), { timeout: 5000 })
    .toBeLessThan(onRelease - 5);
  // The press lands beside the middle, during the coast, and does not move.
  await page.mouse.move(x + 100, y);
  await page.mouse.down();
  const atPress = await timelineTime(page);
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(Math.abs((await timelineTime(page)) - atPress)).toBeLessThan(2);
});

test("the day row goes to the previous day at the same time, and not past today", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(
    page.locator("lookback-card lbc-day-row button.next"),
  ).toBeDisabled();
  await page.locator("lookback-card lbc-day-row button.prev").click();
  await expectRecPicture(page);
  const time = await shownWallTime(page);
  expect(Math.abs(time - (nowSeconds() - DAY_S))).toBeLessThanOrEqual(3_600);
  await expect(
    page.locator("lookback-card lbc-day-row button.next"),
  ).toBeEnabled();
});

test("the date picker keeps the time of day and disables days without recordings", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await page.locator("lookback-card lbc-day-row button.dt").click();
  const picker = page.locator("lookback-card lbc-date-picker");
  await expect(picker.locator("dialog[open]")).toBeVisible();
  // The picker opens on the month of the playhead (today); step to the month of a given day first.
  let view = new Date(nowSeconds() * 1000);
  const goToMonthOf = async (d: Date): Promise<void> => {
    while (
      view.getFullYear() * 12 + view.getMonth() !==
      d.getFullYear() * 12 + d.getMonth()
    ) {
      const back = d.getTime() < view.getTime();
      await picker
        .locator(
          `dialog button.x[aria-label="${back ? "Tháng trước" : "Tháng sau"}"]`,
        )
        .click();
      view = new Date(view.getFullYear(), view.getMonth() + (back ? -1 : 1), 1);
    }
  };
  const cellOf = (d: Date) =>
    picker
      .locator("dialog button.cell")
      .filter({ hasText: new RegExp(`^\\s*${d.getDate()}\\s*$`) });
  // Recordings start 2 days ago: the day three days ago has none, so its cell is disabled.
  const threeAgo = new Date(nowSeconds() * 1000 - 3 * DAY_S * 1000);
  await goToMonthOf(threeAgo);
  await expect(cellOf(threeAgo)).toBeDisabled();
  // The day before the played one, which just after midnight is not the day before today.
  const yesterday = new Date((nowSeconds() - 600 - DAY_S) * 1000);
  await goToMonthOf(yesterday);
  await cellOf(yesterday).click();
  await expectRecPicture(page);
  const time = await shownWallTime(page);
  expect(Math.abs(time - (nowSeconds() - 600 - DAY_S))).toBeLessThanOrEqual(
    3_600,
  );
});

test("in fullscreen the timeline sits above the row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await wake(page);
  await fsButton(page).click();
  await expect.poll(() => inFullscreen(page)).toBe(true);
  const tl = await timeline(page).boundingBox();
  const row = await page
    .locator("lookback-card lbc-action-row div.x")
    .boundingBox();
  if (!tl || !row) throw new Error("no timeline or row box");
  expect(tl.y + tl.height).toBeLessThanOrEqual(row.y + 1);
  await expect(dayRow(page)).toBeHidden();
});

test("in fullscreen the stack hides when idle, and a press on the hidden timeline only wakes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await wake(page);
  await fsButton(page).click();
  await expect.poll(() => inFullscreen(page)).toBe(true);
  await expect(timeline(page)).toHaveAttribute("idle", "", { timeout: 5_000 });
  const box = await page
    .locator("lookback-card lbc-timeline canvas")
    .boundingBox();
  if (!box) throw new Error("no timeline canvas box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(timeline(page)).not.toHaveAttribute("idle", "");
  // The press only woke the stack: still live, no recording.
  await expect(liveButton(page)).toHaveAttribute("data-live", "on");
  expect((await recState(page)).recShown).toBe(false);
  expect(await inFullscreen(page)).toBe(true);
});

test("outside fullscreen the timeline never hides", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.mouse.move(1, 1);
  // A negative check has no event to wait for: the idle time is 3 s.
  await page.waitForTimeout(3_500);
  await expect(timeline(page)).not.toHaveAttribute("idle", "");
});
