import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import type { FakeHaOptions } from "../preview/preview";
import { FIXTURE_DIR, playlistFor, readFixture } from "./hls-fixture";

// Fake Home Assistant for the recording tests: the preview page answers recordings and events calls
// (options through window.__lbcFake), and this routes the http side: vod playlists and fixture segments.

export interface HaOptions extends FakeHaOptions {
  // The first n vod playlist requests answer 401.
  vodUnauthorized?: number;
  // Each vod playlist waits this long before its reply.
  vodDelayMs?: number;
  // The first n one-second vod starts answer 500 for every request, retries included.
  brokenSeconds?: number;
  // The first n event picture requests fail.
  pictureFailures?: number;
  // The first n event picture requests never get an answer.
  pictureHang?: number;
  // The first n event picture requests stop after a part of a JPEG.
  pictureStops?: number;
  // Each event picture answers this late.
  pictureDelayMs?: number;
}

export interface HaState {
  // Every vod playlist request, with the window it asked for and the status it got.
  vod: { ra: number; rb: number; status: number }[];
  // Every event picture request, in the order made.
  pictures: string[];
  // Most event picture requests open at once.
  pictureMax: number;
  // Calls the card made to Home Assistant, as sent (type, instance_id, after, before, path...).
  calls: () => Promise<Record<string, unknown>[]>;
}

const VOD_RE =
  /^http:\/\/fake\.test\/api\/frigate\/[^/]+\/vod\/[^/]+\/start\/(\d+)\/end\/(\d+)\/index\.m3u8/;
const SEG_RE = /^http:\/\/fake\.test\/fake-vod\/([\w.]+)$/;
const CORS = { "access-control-allow-origin": "*" };
const SEG_BASE = "http://fake.test/fake-vod";

export async function fakeHa(
  page: Page,
  opts: HaOptions = {},
): Promise<HaState> {
  const state: HaState = {
    vod: [],
    pictures: [],
    pictureMax: 0,
    calls: () =>
      page.evaluate(() => {
        const w = window as { __lbcCalls?: Record<string, unknown>[] };
        return w.__lbcCalls ?? [];
      }),
  };
  await page.addInitScript((o: HaOptions) => {
    (window as { __lbcFake?: HaOptions }).__lbcFake = o;
  }, opts);
  let unauthorized = opts.vodUnauthorized ?? 0;
  let brokenLeft = opts.brokenSeconds ?? 0;
  const broken = new Set<number>();
  let pictureFailures = opts.pictureFailures ?? 0;
  let pictureHang = opts.pictureHang ?? 0;
  let pictureStops = opts.pictureStops ?? 0;
  const pictureDelayMs = opts.pictureDelayMs ?? 0;
  // A JPEG that stops before its end: no FF D9.
  const stopped = Buffer.from([
    0xff,
    0xd8,
    ...new Array<number>(2000).fill(0x11),
  ]);
  let inFlight = 0;
  await page.route(/\/fake-front_door\.svg\?picture=1/, async (route) => {
    state.pictures.push(route.request().url());
    inFlight += 1;
    state.pictureMax = Math.max(state.pictureMax, inFlight);
    try {
      if (pictureFailures > 0) {
        pictureFailures--;
        await route.abort();
        return;
      }
      if (pictureHang > 0) {
        pictureHang--;
        return;
      }
      if (pictureStops > 0) {
        pictureStops--;
        await route.fulfill({
          status: 200,
          headers: { "content-type": "image/jpeg" },
          body: stopped,
        });
        return;
      }
      if (pictureDelayMs > 0)
        await new Promise((r) => setTimeout(r, pictureDelayMs));
      await route.continue();
    } finally {
      inFlight -= 1;
    }
  });
  await page.route(/^http:\/\/fake\.test\//, async (route) => {
    const url = route.request().url();
    const vod = VOD_RE.exec(url);
    if (vod) {
      const ra = Number(vod[1]);
      const rb = Number(vod[2]);
      if (unauthorized > 0) {
        unauthorized--;
        state.vod.push({ ra, rb, status: 401 });
        await route.fulfill({ status: 401, headers: CORS, body: "" });
        return;
      }
      if (rb - ra === 1 && !broken.has(ra) && brokenLeft > 0) {
        broken.add(ra);
        brokenLeft--;
      }
      if (rb - ra === 1 && broken.has(ra)) {
        state.vod.push({ ra, rb, status: 500 });
        await route.fulfill({ status: 500, headers: CORS, body: "" });
        return;
      }
      state.vod.push({ ra, rb, status: 200 });
      if (opts.vodDelayMs)
        await new Promise((r) => setTimeout(r, opts.vodDelayMs));
      const body = playlistFor(readFixture(), SEG_BASE, ra, rb);
      await route.fulfill({
        status: 200,
        headers: { ...CORS, "content-type": "application/vnd.apple.mpegurl" },
        body,
      });
      return;
    }
    const seg = SEG_RE.exec(url);
    if (seg?.[1]) {
      const name = seg[1];
      const bytes = readFileSync(resolve(FIXTURE_DIR, name));
      await route.fulfill({
        status: 200,
        headers: { ...CORS, "content-type": "video/mp4" },
        body: bytes,
      });
      return;
    }
    await route.fulfill({ status: 404, headers: CORS, body: "" });
  });
  return state;
}
