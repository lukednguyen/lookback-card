import { chromium } from "@playwright/test";
import { BASE_URL, recordClip, saveClip } from "./clip";
import { buildFixture } from "./hls-fixture";

// Builds the HLS recording fixture (ffmpeg) and records the shared live clip once per run, after the dev server is up.
export default async function globalSetup(): Promise<void> {
  buildFixture();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${BASE_URL}/index.html`);
    saveClip(await page.evaluate(recordClip));
  } finally {
    await browser.close();
  }
}
