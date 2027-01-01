import type { Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket, shownTime } from "./fake-socket";
import { expect, test } from "./fixtures";
import { expectRecPicture, nowSeconds, tapTime } from "./rec";

// Quality menu and badge against the fake socket (see fake-socket.ts).
// Real waits only: video frames do not follow the fake clock.

async function openCard(page: Page, query = ""): Promise<void> {
  await page.goto(`/index.html?ws=ws://fake.test${query}`);
}

const badge = (page: Page) =>
  page.locator("lookback-card lbc-action-row button.quality");
const menu = (page: Page) =>
  page.locator(
    "lookback-card lbc-action-row lbc-quality-menu .qm, lookback-card lbc-action-row lbc-quality-menu .qd",
  );
const option = (page: Page, label: string) =>
  menu(page).getByRole("menuitemradio", { name: new RegExp(label) });

test("badge shows HD and opens a menu that closes on Escape", async ({
  page,
}) => {
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await expect(badge(page)).toContainText("HD");
  await badge(page).click();
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
});

test("picking SD requests the sub stream and the badge follows", async ({
  page,
}) => {
  const state = await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await badge(page).click();
  await option(page, "SD").click();
  await expect
    .poll(() => state.urls.some((u) => u.includes("src=front_door_sub")), {
      timeout: 15_000,
    })
    .toBe(true);
  await expect(badge(page)).toContainText("SD");
  await expect(menu(page)).toHaveCount(0);
  await expectPicture(page);
});

test("the menu closes on an outside tap", async ({ page }) => {
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await badge(page).click();
  await expect(menu(page)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(menu(page)).toHaveCount(0);
});

test("the menu closes on resize", async ({ page }) => {
  await page.setViewportSize({ width: 1001, height: 700 });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await badge(page).click();
  await expect(menu(page)).toBeVisible();
  await page.setViewportSize({ width: 1001, height: 640 });
  await expect(menu(page)).toHaveCount(0);
});

test("a failed switch shows its text and keeps the picture", async ({
  page,
}) => {
  // Only the sub stream stays silent; the main stream keeps feeding.
  await fakeSocket(page, {
    streamFault: { match: "src=front_door_sub", mode: "silent" },
  });
  await openCard(page, "&single=1");
  await expectPicture(page);
  await badge(page).click();
  await option(page, "SD").click();
  await expect(page.locator("lookback-card span.hint")).toHaveText(
    "Chưa chuyển được sang SD",
    { timeout: 30_000 },
  );
  await expect(badge(page)).toContainText("HD");
  const before = await shownTime(page);
  await expect
    .poll(() => shownTime(page), { timeout: 10_000 })
    .toBeGreaterThan(before + 0.5);
});

interface Geometry {
  button: { top: number; bottom: number; left: number };
  menu: { top: number; bottom: number; left: number; height: number };
  panelScrollHeight: number;
  viewportHeight: number;
  scrollable: boolean;
}

// Moves the card on the page so the quality button's centre lands on `y` (viewport pixels).
// The margin is measured again after the move; the caller asserts the result it needs.
async function placeButton(page: Page, y: number): Promise<void> {
  const centre = async (): Promise<number> => {
    const b = await badge(page).boundingBox();
    if (!b) throw new Error("no quality button");
    return b.y + b.height / 2;
  };
  // The action row sits in sticky blocks, which would move only part of the way with the margin.
  // Making them static here lets the margin move the badge by the whole delta.
  // The room under the header is held at 0, as the card would change it to undo the move.
  await page.evaluate(() => {
    const root = document.querySelector("lookback-card")?.shadowRoot;
    if (!root) throw new Error("no card root");
    if (root.querySelector("#static-sticky")) return;
    const st = document.createElement("style");
    st.id = "static-sticky";
    st.textContent =
      ":host { --room: 0px !important; } .sticky, .top, lbc-camera-strip, .daybar { position: static !important; }";
    root.append(st);
  });
  const delta = y - (await centre());
  await page.evaluate((d) => {
    const host = document.getElementById("host");
    if (!host) throw new Error("no host");
    const current = Number.parseFloat(getComputedStyle(host).marginTop);
    host.style.marginTop = `${current + d}px`;
  }, delta);
  expect(Math.abs((await centre()) - y)).toBeLessThan(1);
}

async function geometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const row = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector("lbc-action-row")?.shadowRoot;
    const b = row?.querySelector("button.quality")?.getBoundingClientRect();
    const panel = row
      ?.querySelector("lbc-quality-menu")
      ?.shadowRoot?.querySelector<HTMLElement>(".qm");
    const m = panel?.getBoundingClientRect();
    if (!b || !m || !panel) throw new Error("menu or button missing");
    return {
      button: { top: b.top, bottom: b.bottom, left: b.left },
      menu: { top: m.top, bottom: m.bottom, left: m.left, height: m.height },
      panelScrollHeight: panel.scrollHeight,
      viewportHeight: document.documentElement.clientHeight,
      scrollable: panel.scrollHeight > panel.clientHeight,
    };
  });
}

test("the menu opens down when there is room below", async ({ page }) => {
  await page.setViewportSize({ width: 1001, height: 1000 });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await badge(page).click();
  const g = await geometry(page);
  expect(Math.abs(g.menu.top - (g.button.bottom + 8))).toBeLessThan(1.5);
  expect(Math.abs(g.menu.left - g.button.left)).toBeLessThan(1.5);
  expect(g.menu.bottom).toBeLessThanOrEqual(g.viewportHeight);
});

test("the menu opens up when there is only room above", async ({ page }) => {
  await page.setViewportSize({ width: 1001, height: 700 });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  // Precondition: the button sits low, so the space below is short.
  await placeButton(page, 700 - 26 - 16);
  await badge(page).click();
  const g = await geometry(page);
  // Precondition: below is too short for the menu, above is the larger side.
  expect(g.viewportHeight - g.button.bottom - 16).toBeLessThan(g.menu.height);
  expect(Math.abs(g.menu.bottom - (g.button.top - 8))).toBeLessThan(1.5);
  expect(Math.abs(g.menu.left - g.button.left)).toBeLessThan(1.5);
});

test("with room on neither side the larger side scrolls inside the viewport", async ({
  page,
}) => {
  const height = 300;
  // Under 800 px the card has one column; beside the events the menu would be a sheet here.
  await page.setViewportSize({ width: 780, height });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  // Centre the button a little below the middle: the space above is then slightly larger.
  await placeButton(page, 16 + height / 2 + 2);
  await badge(page).click();
  const g = await geometry(page);
  const above = g.button.top - 16;
  const below = g.viewportHeight - g.button.bottom - 16;
  // Precondition: neither side fits the menu, the menu's own scroll height is the measure.
  expect(above).toBeLessThan(g.panelScrollHeight);
  expect(below).toBeLessThan(g.panelScrollHeight);
  expect(above).toBeGreaterThan(below);
  expect(Math.abs(g.menu.bottom - (g.button.top - 8))).toBeLessThan(1.5);
  expect(g.menu.height).toBeLessThanOrEqual(above + 1);
  expect(g.menu.top).toBeGreaterThanOrEqual(0);
  expect(g.scrollable).toBe(true);
});

test("a quality picked while paused shows at once and streams on resume", async ({
  page,
}) => {
  const state = await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.locator("lookback-card button.play").click();
  await expect.poll(() => state.closed, { timeout: 5_000 }).toBeGreaterThan(0);
  await badge(page).click();
  await option(page, "SD").click();
  await expect(badge(page)).toContainText("SD");
  const urls = state.urls.length;
  await page.waitForTimeout(1_000);
  expect(state.urls.length).toBe(urls);
  await page.locator("lookback-card button.play").click();
  await expect
    .poll(() => state.urls.some((u) => u.includes("src=front_door_sub")), {
      timeout: 15_000,
    })
    .toBe(true);
  await expectPicture(page);
});

test("SD then Auto keeps SD on screen at once and shows HD within 25 s", async ({
  page,
}) => {
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await badge(page).click();
  await option(page, "SD").click();
  await expect(badge(page)).toContainText("SD");
  await badge(page).click();
  await option(page, "Tự động").click();
  await expect(badge(page)).toContainText("SD");
  await expect(badge(page)).toContainText("HD", { timeout: 25_000 });
  await expectPicture(page);
});

// A phone is a touch device: its menu is the bottom sheet.
test.describe("on a phone @no-firefox", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("on a phone width the menu is a sheet", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    await fakeSocket(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await badge(page).click();
    await expect(
      page.locator("lookback-card lbc-action-row lbc-quality-menu dialog.qd"),
    ).toBeVisible();
  });

  test("a click on the sheet backdrop closes it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    await fakeSocket(page);
    await openCard(page, "&single=1");
    await expectPicture(page);
    await badge(page).click();
    const sheet = page.locator(
      "lookback-card lbc-action-row lbc-quality-menu dialog.qd",
    );
    await expect(sheet).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(sheet).toHaveCount(0);
  });
});

test("after a recording and back to live the menu opens by the quality button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1001, height: 1000 });
  await fakeSocket(page);
  await fakeHa(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await tapTime(page, nowSeconds() - 600);
  await expectRecPicture(page);
  await page.locator("lookback-card button.live").click();
  await expectPicture(page);
  await badge(page).click();
  const g = await geometry(page);
  expect(Math.abs(g.menu.left - g.button.left)).toBeLessThan(1.5);
  const below = g.menu.top - g.button.bottom;
  const above = g.button.top - g.menu.bottom;
  expect(Math.min(Math.abs(below), Math.abs(above))).toBeLessThanOrEqual(12);
});

test("a 460 px card on a mouse page opens the menu by the button, not as a sheet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await fakeSocket(page);
  await openCard(page, "&single=1");
  await expectPicture(page);
  await page.addStyleTag({
    content: "#host { max-width: 460px !important; }",
  });
  await expect
    .poll(async () =>
      Math.round(
        (await page.locator("lookback-card").boundingBox())?.width ?? 0,
      ),
    )
    .toBe(460);
  await badge(page).click();
  await expect(menu(page)).toBeVisible();
  await expect(
    page.locator("lookback-card lbc-action-row lbc-quality-menu dialog.qd"),
  ).toHaveCount(0);
  const g = await geometry(page);
  expect(Math.abs(g.menu.left - g.button.left)).toBeLessThan(1.5);
  const below = g.menu.top - g.button.bottom;
  const above = g.button.top - g.menu.bottom;
  expect(Math.min(Math.abs(below), Math.abs(above))).toBeLessThanOrEqual(12);
});

test("the camera picture and title both have the pointer cursor", async ({
  page,
}) => {
  await fakeSocket(page);
  await openCard(page, "&cams=4");
  await expectPicture(page);
  const cam = page.locator("lookback-card lbc-camera-strip button.cm").first();
  await expect(cam.locator(".th")).toHaveCSS("cursor", "pointer");
  await expect(cam.locator(".nm")).toHaveCSS("cursor", "pointer");
});
