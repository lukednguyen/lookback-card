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
  timelineCanvas,
} from "./rec";

// Keyboard on the timeline and the clip strip (fake socket and fake HA, see fake-ha.ts).

const clipButton = (page: Page): Locator =>
  page.locator("lookback-card lbc-action-row button.clip");
const clipDialog = (page: Page): Locator =>
  page.locator("lookback-card lbc-clip-dialog dialog[open]");

test("PageDown on the timeline seeks once after the keys rest", async ({
  page,
}) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  const tl = page.locator("lookback-card lbc-timeline");
  await tl.evaluate((el) => {
    el.setAttribute("data-seeks", "0");
    el.addEventListener("seek", () =>
      el.setAttribute(
        "data-seeks",
        String(Number(el.getAttribute("data-seeks")) + 1),
      ),
    );
  });
  await timelineCanvas(page).focus();
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageDown");
  await expect(tl).toHaveAttribute("data-seeks", "1");
  await expectRecPicture(page);
  // Two PageDown presses of 600 s each, from now minus 600 s.
  expect(
    Math.abs((await shownWallTime(page)) - (nowSeconds() - 1800)),
  ).toBeLessThanOrEqual(30);
  await page.keyboard.press("End");
  await expect.poll(async () => (await recState(page)).recShown).toBe(false);
  await page.keyboard.press("Home");
  await expectRecPicture(page);
});

test("the clip start moves with the arrow keys", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await clipButton(page).click();
  await expect(clipDialog(page)).toBeVisible();
  const part = page.locator(
    "lookback-card lbc-clip-dialog lbc-clip-strip .part.a",
  );
  const startText = page.locator("lookback-card lbc-clip-dialog .tt").first();
  await part.focus();
  const before = Number(await part.getAttribute("aria-valuenow"));
  const text = await startText.textContent();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  await expect(part).toHaveAttribute("aria-valuenow", String(before - 3));
  await expect(startText).not.toHaveText(text ?? "");
});

test("a tap on the timeline leaves no focus ring", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.keyboard.press("Shift");
  await tapTime(page, nowSeconds() - 600);
  const ring = await timelineCanvas(page).evaluate((c) => {
    const s = getComputedStyle(c);
    return { style: s.outlineStyle, width: s.outlineWidth };
  });
  expect(ring.style === "none" || ring.width === "0px").toBe(true);
});

test("the card lists itself, and its stub config sets up", async ({ page }) => {
  await fakeSocket(page, {});
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  const result = await page.evaluate(() => {
    const ctor = customElements.get("lookback-card");
    if (!ctor) throw new Error("card not defined");
    const stub = Reflect.apply(Reflect.get(ctor, "getStubConfig"), ctor, [
      {
        states: {
          "camera.front_door": {
            attributes: { camera_name: "front_door", client_id: "frigate" },
          },
        },
      },
    ]);
    const el = document.createElement("lookback-card");
    Reflect.apply(Reflect.get(el, "setConfig"), el, [
      Object.assign({ type: "custom:lookback-card" }, stub),
    ]);
    const w = window as Window & {
      customCards?: { type: string; preview: boolean }[];
    };
    return (w.customCards ?? [])
      .filter((c) => c.type === "lookback-card")
      .map((c) => c.preview);
  });
  expect(result).toEqual([false]);
});
