import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { loadClip } from "./clip";

// Fake Frigate socket and picture checks, shared by every live spec.
// The clip is VP8 WebM recorded in the page, because Chromium has no H.264 here.

export interface FakeOptions {
  failPrimary?: boolean;
  closeFirstAfterMs?: number;
  silent?: boolean;
  // Sockets whose URL contains `match` stay silent or close, the other streams feed as usual.
  streamFault?: { match: string; mode: "silent" | "close" };
}

export interface FakeState {
  urls: string[];
  closed: number;
}

let clip: string[] | null = null;

// Loaded on first use, inside a test: global setup records the clip before any test runs.
function clipChunks(): string[] {
  clip ??= loadClip();
  return clip;
}

// Playwright delivers only string and Buffer frames; Uint8Array and ArrayBuffer are dropped.
function bytesOf(b64: string): Buffer {
  return Buffer.from(b64, "base64");
}

async function feed(
  ws: WebSocketRoute,
  socketNo: number,
  opts: FakeOptions,
): Promise<void> {
  const chunks = clipChunks();
  for (let i = 0; i < chunks.length; i++) {
    if (
      opts.closeFirstAfterMs !== undefined &&
      socketNo === 1 &&
      i * 100 >= opts.closeFirstAfterMs
    ) {
      ws.close();
      return;
    }
    try {
      const chunk = chunks[i];
      if (chunk === undefined) return;
      ws.send(bytesOf(chunk));
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function fakeSocket(
  page: Page,
  opts: FakeOptions = {},
): Promise<FakeState> {
  const state: FakeState = { urls: [], closed: 0 };
  await page.routeWebSocket(/^ws:\/\/fake\.test\//, (ws) => {
    const no = state.urls.length + 1;
    state.urls.push(ws.url());
    ws.onClose(() => {
      state.closed++;
    });
    if (opts.failPrimary && ws.url().includes("/go2rtc/ws/")) {
      ws.close();
      return;
    }
    const fault = opts.streamFault;
    if (fault && ws.url().includes(fault.match)) {
      if (fault.mode === "close") ws.close();
      else ws.onMessage(() => undefined);
      return;
    }
    ws.onMessage((m) => {
      if (typeof m !== "string" || !m.includes('"mse"')) return;
      ws.send(
        JSON.stringify({ type: "mse", value: 'video/webm; codecs="vp8"' }),
      );
      if (opts.silent) return;
      void feed(ws, no, opts);
    });
  });
  return state;
}

export async function shownTime(page: Page): Promise<number> {
  return page.evaluate(() => {
    const card = document.querySelector("lookback-card");
    const v = card?.shadowRoot?.querySelector("video.slot.shown");
    return v instanceof HTMLVideoElement ? v.currentTime : 0;
  });
}

export async function expectPicture(page: Page): Promise<void> {
  await expect
    .poll(() => shownTime(page), { timeout: 25_000 })
    .toBeGreaterThan(0.3);
}
