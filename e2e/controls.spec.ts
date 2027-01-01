import type { Locator, Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";
import { checkedInViewport } from "./geometry";

// Controls on the picture: auto-hide, the first tap only wakes, pause and resume,
// the Trực tiếp pill (see fake-socket.ts). Real waits only: video frames do not follow the fake clock.

// Tall enough for the strip on top: the fullscreen button sits below 720 px otherwise.
test.use({ viewport: { width: 1280, height: 1000 } });

async function openCard(page: Page): Promise<void> {
  await page.goto("/index.html?ws=ws://fake.test");
}

function controls(page: Page): Locator {
  return page.locator("lookback-card lbc-video-controls");
}

function playButton(page: Page): Locator {
  return page.locator("lookback-card button.play");
}

function liveButton(page: Page): Locator {
  return page.locator("lookback-card button.live");
}

// One fullscreen button per mode: on the picture outside fullscreen, in the row in fullscreen.
function fsButton(page: Page): Locator {
  return page.locator("lookback-card button.fullscreen");
}

async function inFullscreen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const frame = document
      .querySelector("lookback-card")
      ?.shadowRoot?.querySelector(".frame");
    return frame instanceof HTMLElement && frame.matches(":fullscreen");
  });
}

function stillImage(page: Page): Locator {
  return page.locator("lookback-card img.still");
}

async function centerOf(
  page: Page,
  selector: string,
): Promise<[number, number]> {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return checkedInViewport(
    page,
    box.x + box.width / 2,
    box.y + box.height / 2,
    selector,
  );
}

// A point on the picture that no control covers: left of the centre, below the pill.
async function pictureSpot(page: Page): Promise<[number, number]> {
  const box = await page.locator("lookback-card div.stage").boundingBox();
  if (!box) throw new Error("no stage box");
  return checkedInViewport(
    page,
    box.x + 40,
    box.y + box.height / 2,
    "picture spot",
  );
}

// Synthetic touch drag: pointer events fired on the element, as a finger would send them.
async function touchDragOn(page: Page, selector: string): Promise<void> {
  await page
    .locator(selector)
    .first()
    .evaluate(async (el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      let y = r.top + r.height / 2;
      const fire = (type: string): void => {
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            composed: true,
            pointerType: "touch",
            isPrimary: true,
            clientX: x,
            clientY: y,
          }),
        );
      };
      fire("pointerdown");
      for (let i = 0; i < 10; i++) {
        y -= 8;
        fire("pointermove");
        await new Promise((done) => setTimeout(done, 16));
      }
      fire("pointerup");
    });
}

async function stageCursor(page: Page): Promise<string> {
  return page
    .locator("lookback-card div.stage")
    .evaluate((el) => getComputedStyle(el).cursor);
}

// Computed cursor of the element under the point, looking into open shadow roots.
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

test.describe("mouse", () => {
  test("a mouse over the action row does not bring hidden controls back", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 8_000,
    });
    const [x, y] = await centerOf(page, "lookback-card lbc-action-row");
    await page.mouse.move(x, y, { steps: 5 });
    await page.waitForTimeout(300);
    await expect(controls(page)).toHaveAttribute("idle", "");
  });

  test("a resting mouse on the picture hides the controls and cursor after 3 s, a move brings them back", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    const [x, y] = await pictureSpot(page);
    await page.mouse.move(x, y);
    // Real wait: a fake clock would not move the picture.
    await page.waitForTimeout(2_000);
    await expect(controls(page)).not.toHaveAttribute("idle", "");
    expect(await stageCursor(page)).not.toBe("none");
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 3_000,
    });
    expect(await cursorAt(page, [x, y])).toBe("none");
    await page.mouse.move(x + 5, y + 3);
    await expect(controls(page)).not.toHaveAttribute("idle", "");
    expect(await cursorAt(page, [x + 5, y + 3])).not.toBe("none");
    await expect(playButton(page)).toHaveAttribute("data-state", "pause");
  });

  test("controls stay hidden while the mouse moves over the event list", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page);
    await expectPicture(page);
    const [x, y] = await pictureSpot(page);
    await page.mouse.move(x, y);
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 5_000,
    });
    const tile = "lookback-card lbc-event-list button.tile";
    await expect(page.locator(tile).first()).toBeAttached({ timeout: 10_000 });
    const [tx, ty] = await centerOf(page, `${tile} >> nth=0`);
    await page.mouse.move(tx, ty, { steps: 5 });
    await page.waitForTimeout(300);
    await expect(controls(page)).toHaveAttribute("idle", "");
  });

  test("the controls hide 1 s after the mouse leaves the picture", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    const [x, y] = await pictureSpot(page);
    await page.mouse.move(x, y);
    await page.mouse.move(1, 1);
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 2_500,
    });
  });

  test("in fullscreen the first click of a resting mouse on hidden controls only wakes them", async ({
    page,
  }) => {
    const state = await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    const [x, y] = await pictureSpot(page);
    await page.mouse.move(x, y);
    await fsButton(page).click();
    await expect.poll(() => inFullscreen(page)).toBe(true);
    // Only here: a move after fullscreen is confirmed, then no more moves.
    const [cx, cy] = await centerOf(page, "lookback-card button.play");
    await page.mouse.move(cx, cy);
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 5_000,
    });
    expect(await cursorAt(page, [cx, cy])).toBe("none");
    const urls = state.urls.length;
    // No move before the press: a move would wake the controls first.
    await page.mouse.down();
    await page.mouse.up();
    await expect(controls(page)).not.toHaveAttribute("idle", "");
    await expect(playButton(page)).toHaveAttribute("data-state", "pause");
    await page.waitForTimeout(1_000);
    expect(state.urls.length).toBe(urls);
    await page.mouse.down();
    await page.mouse.up();
    await expect(playButton(page)).toHaveAttribute("data-state", "play");
  });
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("controls hide 5 s after the last touch, not before", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    const [x, y] = await pictureSpot(page);
    await page.touchscreen.tap(x, y);
    // Real wait: a fake clock would not move the picture.
    await page.waitForTimeout(4_000);
    await expect(controls(page)).not.toHaveAttribute("idle", "");
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 3_000,
    });
  });
});

test.describe("pause and resume", () => {
  test("pause closes the stream, keeps the frame, the play button resumes live", async ({
    page,
  }) => {
    const state = await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await playButton(page).click();
    await expect(playButton(page)).toHaveAttribute("data-state", "play");
    await expect
      .poll(() => state.closed, { timeout: 5_000 })
      .toBeGreaterThan(0);
    await expect(stillImage(page)).toBeVisible();
    await expect(stillImage(page)).toHaveAttribute("src", /^data:image\/jpeg/);
    await expect(liveButton(page)).toHaveAttribute("data-live", "off");
    const urls = state.urls.length;
    // Real wait: a paused card must open no socket.
    await page.waitForTimeout(3_000);
    expect(state.urls.length).toBe(urls);
    await expect(controls(page)).not.toHaveAttribute("idle", "");

    await playButton(page).click();
    await expect(playButton(page)).toHaveAttribute("data-state", "pause");
    await expect.poll(() => state.urls.length).toBe(urls + 1);
    await expect(stillImage(page)).toBeHidden({ timeout: 25_000 });
  });

  test("a tap on the picture does not resume a paused card", async ({
    page,
  }) => {
    const state = await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await playButton(page).click();
    await expect(playButton(page)).toHaveAttribute("data-state", "play");
    const urls = state.urls.length;
    const [x, y] = await pictureSpot(page);
    await page.mouse.click(x, y);
    await page.waitForTimeout(2_000);
    expect(state.urls.length).toBe(urls);
    await expect(playButton(page)).toHaveAttribute("data-state", "play");
  });

  test("a pause survives hide and show", async ({ page }) => {
    const state = await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await playButton(page).click();
    await expect
      .poll(() => state.closed, { timeout: 5_000 })
      .toBeGreaterThan(0);
    const urls = state.urls.length;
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
    await page.waitForTimeout(2_000);
    expect(state.urls.length).toBe(urls);
    await expect(playButton(page)).toHaveAttribute("data-state", "play");
    await expect(stillImage(page)).toBeVisible();
  });

  test("the Trực tiếp pill resumes a paused card", async ({ page }) => {
    const state = await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await playButton(page).click();
    await expect
      .poll(() => state.closed, { timeout: 5_000 })
      .toBeGreaterThan(0);
    const urls = state.urls.length;
    await liveButton(page).click();
    await expect.poll(() => state.urls.length).toBe(urls + 1);
    await expect(playButton(page)).toHaveAttribute("data-state", "pause");
  });
});

test.describe("touch on hidden controls", () => {
  test.use({ hasTouch: true });

  // Hides the controls with a tap on the picture, then waits for the touch idle time.
  async function hideControls(page: Page): Promise<void> {
    const [x, y] = await pictureSpot(page);
    await page.touchscreen.tap(x, y);
    await expect(controls(page)).toHaveAttribute("idle", "", {
      timeout: 7_000,
    });
  }

  test("a touch drag on the event list keeps hidden controls hidden", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await fakeSocket(page, {});
    await fakeHa(page);
    await openCard(page);
    await expectPicture(page);
    await hideControls(page);
    await expect(
      page.locator("lookback-card lbc-event-list button.tile").first(),
    ).toBeAttached({ timeout: 10_000 });
    await touchDragOn(page, "lookback-card lbc-event-list .list");
    await page.waitForTimeout(300);
    await expect(controls(page)).toHaveAttribute("idle", "");
  });

  test("a touch on the picture still wakes hidden controls", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await hideControls(page);
    const [x, y] = await pictureSpot(page);
    await page.touchscreen.tap(x, y);
    await expect(controls(page)).not.toHaveAttribute("idle", "");
  });

  test("a touch on the hidden play button only wakes the controls", async ({
    page,
  }) => {
    const state = await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await hideControls(page);
    const [cx, cy] = await centerOf(page, "lookback-card button.play");
    const closed = state.closed;
    const urls = state.urls.length;
    await page.touchscreen.tap(cx, cy);
    await expect(controls(page)).not.toHaveAttribute("idle", "");
    await expect(playButton(page)).toHaveAttribute("data-state", "pause");
    // Real wait: a pause would close the socket within this time.
    await page.waitForTimeout(1_500);
    expect(state.closed).toBe(closed);
    expect(state.urls.length).toBe(urls);
    await expect(playButton(page)).toHaveAttribute("data-state", "pause");
  });

  test("a touch on the hidden fullscreen button only wakes the controls", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await openCard(page);
    await expectPicture(page);
    await hideControls(page);
    const [fx, fy] = await centerOf(page, "lookback-card button.fullscreen");
    await page.touchscreen.tap(fx, fy);
    await expect(controls(page)).not.toHaveAttribute("idle", "");
    await page.waitForTimeout(500);
    const inFullscreen = await page.evaluate(
      () => document.fullscreenElement !== null,
    );
    expect(inFullscreen).toBe(false);
  });
});

test("while the loading text shows, the play button is not rendered", async ({
  page,
}) => {
  await fakeSocket(page, { silent: true });
  await openCard(page);
  await expect(page.locator("lookback-card span.loading")).toBeVisible();
  await expect(playButton(page)).toHaveCount(0);
});

test("the play button returns and the loading text goes with the first picture", async ({
  page,
}) => {
  await fakeSocket(page);
  await openCard(page);
  await expectPicture(page);
  await expect(page.locator("lookback-card span.loading")).toBeHidden();
  await expect(playButton(page)).toHaveCount(1);
});
