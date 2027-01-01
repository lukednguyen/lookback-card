import type { Settings } from "../config";
import { type HomeAssistant, stillUrl } from "../ha";

const STILL_MS = 1000;
const RETRY_MS = 5000;
const THUMB_HEIGHT = 180;

// Refreshes the live still once a second while shown. A failed still waits before the next try.
export class StillRefresher {
  private readonly img: () => HTMLImageElement | null;
  private readonly source: () => string | null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private retryAt = 0;

  constructor(img: () => HTMLImageElement | null, source: () => string | null) {
    this.img = img;
    this.source = source;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  show(): void {
    this.refresh();
    if (this.timer === null)
      this.timer = setInterval(() => this.refresh(), STILL_MS);
  }

  hide(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  failed(): void {
    this.retryAt = Date.now() + RETRY_MS;
  }

  clearRetry(): void {
    this.retryAt = 0;
  }

  private refresh(): void {
    const el = this.img();
    if (!el || Date.now() < this.retryAt) return;
    const url = this.source();
    if (url) el.src = url;
  }
}

// One still per camera for the strip, refreshed on the thumb interval while the page is visible.
export class ThumbRefresher {
  urls: (string | undefined)[] = [];
  private readonly hass: () => HomeAssistant | undefined;
  private readonly settings: () => Settings | null;
  private readonly changed: () => void;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    hass: () => HomeAssistant | undefined,
    settings: () => Settings | null,
    changed: () => void,
  ) {
    this.hass = hass;
    this.settings = settings;
    this.changed = changed;
  }

  start(): void {
    const settings = this.settings();
    if (!settings || settings.cameras.length < 2) return;
    if (this.timer !== null || document.hidden) return;
    this.refresh();
    this.timer = setInterval(
      () => this.refresh(),
      settings.thumbInterval * 1000,
    );
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private refresh(): void {
    const hass = this.hass();
    if (!hass) return;
    // The timestamp makes each refresh a new request, as in the reference card.
    this.urls = (this.settings()?.cameras ?? []).map((c) => {
      const url = stillUrl(hass, c.entity);
      if (!url) return undefined;
      return `${url}${url.includes("?") ? "&" : "?"}height=${THUMB_HEIGHT}&t=${Date.now()}`;
    });
    this.changed();
  }
}
