import { expectPicture, fakeSocket } from "./fake-socket";
import { expect, test } from "./fixtures";

// Render filter and offline camera tiles against the preview page (see preview/preview.ts).

interface HassLike {
  states: Record<string, { state: string; attributes: object } | undefined>;
  [key: string]: unknown;
}

interface CardLike {
  hass: HassLike;
  render: () => unknown;
  updateComplete: Promise<boolean>;
}

test("unrelated hass changes do not re-render the card or the camera strip", async ({
  page,
}) => {
  await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test&thumb=60");
  await expectPicture(page);
  await page.evaluate(() => {
    const card = document.querySelector<HTMLElement & CardLike>(
      "lookback-card",
    );
    const strip = card?.shadowRoot?.querySelector<
      HTMLElement & { render: () => unknown }
    >("lbc-camera-strip");
    if (!card || !strip) throw new Error("card or strip missing");
    const counts = { card: 0, strip: 0 };
    (window as unknown as { __renders: typeof counts }).__renders = counts;
    const cardRender = card.render.bind(card);
    card.render = () => {
      counts.card += 1;
      return cardRender();
    };
    const stripRender = strip.render.bind(strip);
    strip.render = () => {
      counts.strip += 1;
      return stripRender();
    };
  });
  for (let i = 0; i < 20; i++) {
    await page.evaluate((n) => {
      const card = document.querySelector<HTMLElement & CardLike>(
        "lookback-card",
      );
      if (!card) throw new Error("card missing");
      const h = card.hass;
      card.hass = {
        ...h,
        states: {
          ...h.states,
          "sensor.power": { state: String(n), attributes: {} },
        },
      };
    }, i);
  }
  await page.evaluate(async () => {
    const card = document.querySelector<HTMLElement & CardLike>(
      "lookback-card",
    );
    await card?.updateComplete;
  });
  const counts = await page.evaluate(
    () =>
      (window as unknown as { __renders: { card: number; strip: number } })
        .__renders,
  );
  expect(counts).toEqual({ card: 0, strip: 0 });
});

test("an unavailable camera shows the placeholder, dimmed and named as offline", async ({
  page,
}) => {
  await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test");
  await expectPicture(page);
  await page.evaluate(() => {
    const card = document.querySelector<HTMLElement & CardLike>(
      "lookback-card",
    );
    if (!card) throw new Error("card missing");
    const h = card.hass;
    card.hass = {
      ...h,
      states: {
        ...h.states,
        "camera.back_yard": {
          state: "unavailable",
          attributes: { friendly_name: "Back yard" },
        },
      },
    };
  });
  const tile = page.locator("lbc-camera-strip button.cm").nth(1);
  await expect(tile).toHaveClass(/\boff\b/);
  await expect(tile).toHaveAttribute("aria-label", /Chưa kết nối được camera/);
  await expect(tile.locator("img")).toHaveCount(0);
  await expect(tile).toBeEnabled();
  await tile.click();
  await expect(tile).toHaveAttribute("aria-pressed", "true");
});

test("the card runs with the properties Home Assistant sets on every card", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await fakeSocket(page);
  await page.goto("/index.html?ws=ws://fake.test&single=1");
  await expectPicture(page);
  // As hui-card and the panel view do.
  await page.evaluate(() => {
    const card = document.querySelector("lookback-card");
    if (!card) throw new Error("card missing");
    Object.assign(card, {
      layout: "panel",
      preview: false,
      editMode: false,
      isPanel: true,
    });
    const parent = card.parentElement;
    card.remove();
    parent?.append(card);
  });
  await expectPicture(page);
  await page.waitForTimeout(1_500);
  expect(errors).toEqual([]);
});
