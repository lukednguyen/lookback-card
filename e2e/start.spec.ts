import type { Page } from "@playwright/test";
import { fakeHa } from "./fake-ha";
import { fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";

// The card starts without a page error in each setup. Every test here also runs in WebKit (@webkit).
// An uncaught error fails the test (see fixtures.ts).

const oneCamera = {
  type: "custom:lookback-card",
  camera: "front_door",
  entity: "camera.front_door",
};

const severalCameras = {
  type: "custom:lookback-card",
  cameras: [
    { camera: "front_door", entity: "camera.front_door" },
    { camera: "back_yard", entity: "camera.back_yard" },
  ],
};

const allOptions = {
  type: "custom:lookback-card",
  instance_id: "frigate",
  thumb_interval: 30,
  delay: 1,
  rec_delay: 0.5,
  suspect: {
    from_zone: "front_yard",
    without_zone: "front_lan_can",
    since: 0,
    label: "Nghi trèo vào",
  },
  cameras: [
    {
      camera: "front_door",
      entity: "camera.front_door",
      name: "Cửa trước",
      sub: "front_door_sub",
      delay: 0.8,
      rec_delay: 1,
    },
    { camera: "back_yard", entity: "camera.back_yard" },
  ],
};

// Sends a config to the card on the page and waits for it to render.
async function setConfig(page: Page, config: object): Promise<void> {
  await page.evaluate(async (cfg) => {
    const card = document.querySelector<
      HTMLElement & {
        setConfig(c: object): void;
        updateComplete: Promise<boolean>;
      }
    >("lookback-card");
    if (!card) throw new Error("card missing");
    card.setConfig(cfg);
    await card.updateComplete;
  }, config);
}

async function expectRendered(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .querySelector("lookback-card")
            ?.shadowRoot?.querySelector(".frame") !== null,
      ),
    )
    .toBe(true);
}

test.describe("start", () => {
  test("@webkit one camera starts without a page error", async ({ page }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await page.goto("/index.html?ws=ws://fake.test&single=1");
    await expectRendered(page);
    await page.waitForTimeout(1_000);
  });

  test("@webkit several cameras start without a page error", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await page.goto("/index.html?ws=ws://fake.test");
    await expectRendered(page);
    await expect(page.locator("lookback-card lbc-camera-strip")).toBeVisible();
  });

  test("@webkit all optional settings start without a page error", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await page.goto("/index.html?ws=ws://fake.test");
    await expectRendered(page);
    await setConfig(page, allOptions);
    await expectRendered(page);
    await setConfig(page, oneCamera);
    await setConfig(page, severalCameras);
    await expectRendered(page);
  });

  test("@webkit setConfig before the element is attached does not throw", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    await page.goto("/index.html?ws=ws://fake.test&single=1");
    await expectRendered(page);
    // A second card, configured before it is attached: this broke once, when zoom reset before the first render.
    await page.evaluate(async (cfg) => {
      const el = document.createElement("lookback-card") as HTMLElement & {
        setConfig(c: object): void;
        updateComplete: Promise<boolean>;
      };
      el.setConfig(cfg);
      const host = document.getElementById("host");
      if (!host) throw new Error("host missing");
      host.append(el);
      await el.updateComplete;
    }, severalCameras);
    await expect
      .poll(() =>
        page.evaluate(() => document.querySelectorAll("lookback-card").length),
      )
      .toBe(2);
  });
  test("@webkit an alert link for the second camera starts without a page error, config set before attach", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    const t = Math.floor(Date.now() / 1000 - 1000);
    // The preview sets the config before it attaches the card, and the link selects the second camera.
    await page.goto(`/index.html?ws=ws://fake.test&cam=back_yard&t=${t}`);
    await expectRendered(page);
    await page.waitForTimeout(1_000);
  });

  test("@webkit an alert link for the second camera starts without a page error, config set after attach", async ({
    page,
  }) => {
    await fakeSocket(page, {});
    await fakeHa(page);
    const t = Math.floor(Date.now() / 1000 - 1000);
    await page.goto(`/index.html?ws=ws://fake.test&cam=back_yard&t=${t}`);
    await expectRendered(page);
    await setConfig(page, severalCameras);
    await expectRendered(page);
  });
});
