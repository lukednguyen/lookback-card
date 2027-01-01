import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import type { FrigateEvent } from "../events/parse";
import { PictureError, PictureQueue, releasePicture } from "../events/picture";
import { eventKey, who } from "../events/rules";
import type { ImageKind } from "../events/store";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import {
  mdiCar,
  mdiCat,
  mdiDog,
  mdiMotionSensor,
  mdiMotorbike,
  mdiWalk,
} from "./icons";
import { retryDelayMs } from "./thumb-retry";

const ICONS: Readonly<Record<string, string>> = {
  person: mdiWalk,
  cat: mdiCat,
  dog: mdiDog,
  motorcycle: mdiMotorbike,
  car: mdiCar,
};
// Downloads with no byte for this long are cut short when the page or the connection comes back.
const KICK_IDLE_MS = 3_000;
// The opening lasts until the user acts, or this long after the first events or note are shown.
const OPENING_MS = 5_000;
const USER_INPUT = [
  "touchstart",
  "touchmove",
  "wheel",
  "keydown",
  "pointerdown",
] as const;
// Keeps the selected tile in view after the user has scrolled the list by hand this long ago.
const HAND_MS = 8000;
// Page scroll events from the list's own scrolling are not a hand; this long after it starts.
const OWN_SCROLL_MS = 1500;

// url is the picture on screen (an object URL), null when none.
// started: when the try in flight began; nextAt: earliest next try after a failure.
// ctl ends the try when the tile's event is gone; again starts the next try at once.
interface Thumb {
  url: string | null;
  loaded: boolean;
  kind: ImageKind;
  fails: number;
  errors: number;
  nextAt: number | null;
  started: number | null;
  seq: number;
  ctl: AbortController | null;
  again: boolean;
}

interface Opening {
  timer: ReturnType<typeof setTimeout> | null;
  ro: ResizeObserver | null;
  mo: MutationObserver | null;
}

// Waiting tries are looked at this often, only while something waits.
const RETRY_TICK_MS = 1000;

const pad = (n: number): string => String(n).padStart(2, "0");

function duration(e: FrigateEvent): string {
  const n = Math.round((e.end ?? Date.now() / 1000) - e.start);
  return n < 60 ? `${n}s` : `${Math.floor(n / 60)}m${pad(n % 60)}s`;
}

// Events of one day, grouped by the hour they start in. Newest first, as given.
// Emits `event-pick` (detail: event). Thumbnails load as the tiles come near the view.
export class LbcEventList extends LitElement {
  static override properties = {
    events: { attribute: false },
    flagged: { attribute: false },
    flagLabel: { attribute: false },
    note: { attribute: false },
    selected: { attribute: false },
    follow: { type: Boolean },
    image: { attribute: false },
    listKey: { attribute: false },
  };

  static override styles = [
    focusRingStyles,
    css`
    :host {
      display: block;
      scroll-margin-top: var(--list-top, 0px);
    }
    :host([hidden]) {
      display: none;
    }
    .list {
      box-sizing: border-box;
      min-height: inherit;
      padding: 0 12px 16px;
    }
    .note {
      position: sticky;
      top: var(--list-top, 0px);
      text-align: center;
      color: var(--secondary-text-color);
      padding: 36px 0;
    }
    .note.wait {
      box-sizing: border-box;
      width: 34px;
      height: 34px;
      margin: 12px auto;
      padding: 0;
      overflow: hidden;
      white-space: nowrap;
      color: transparent;
      border: 3px solid rgba(128, 128, 128, 0.35);
      border-top-color: var(--primary-text-color, #888);
      border-radius: 50%;
      animation: spin 0.9s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .note.wait {
        animation-duration: 2s;
      }
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    h3 {
      margin: 12px 0 6px;
      font-size: 15px;
      font-weight: 400;
      line-height: 20px;
      color: var(--primary-text-color);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: 8px;
    }
    .list > h3:first-child {
      margin-top: 0;
    }
    .tile {
      position: relative;
      aspect-ratio: 16 / 9;
      overflow: hidden;
      scroll-margin-top: var(--list-top, 0px);
      padding: 0;
      border: 0;
      border-radius: 10px;
      background: #333;
      color: #fff;
      font: inherit;
      font-size: 14px;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .tile.on::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: 1;
      border: 4px solid var(--lbc-at, #02708b);
      border-radius: inherit;
      pointer-events: none;
    }
    .tile.flag::after {
      content: "";
      position: absolute;
      inset: 0;
      z-index: 1;
      border: 3px solid #e53935;
      border-radius: inherit;
      pointer-events: none;
    }
    .tile.flag.on::after {
      inset: 6px;
    }
    .tile img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .info {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      display: flex;
      justify-content: space-between;
      line-height: 17px;
      padding: 18px 8px 6px;
      background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
    }
    .tile.on .info {
      padding-bottom: 8px;
    }
    .type {
      position: absolute;
      left: 6px;
      top: 6px;
      width: 18px;
      height: 18px;
      padding: 4px;
      border-radius: 50%;
      background: rgba(0, 0, 0, 0.6);
      box-sizing: content-box;
    }
    .type svg {
      width: 18px;
      height: 18px;
      fill: currentColor;
    }
    .tags {
      position: absolute;
      left: 38px;
      right: 6px;
      top: 5px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 1px;
      font-size: 11px;
      line-height: 15px;
    }
    .tags span {
      max-width: 100%;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      padding: 0 5px;
      border-radius: 6px;
      background: rgba(0, 0, 0, 0.6);
    }
    .tags .rl {
      background: #c62828;
      font-weight: 700;
    }
  `,
  ];

  declare events: FrigateEvent[];
  declare flagged: Set<string>;
  declare flagLabel: string;
  declare note: string;
  declare selected: string | null;
  declare follow: boolean;
  declare image: (e: FrigateEvent, kind?: ImageKind) => Promise<string>;
  // Camera and day; a change opens the list at its start.
  declare listKey: string;

  // Signed thumbnail link per event key.
  private readonly urls = new Map<string, Thumb>();
  private readonly byKey = new Map<string, FrigateEvent>();
  private readonly nearKeys = new Set<string>();
  private readonly pictures = new PictureQueue();
  // While the page settles after a load, the list is kept at its start.
  private opening: Opening | null = null;
  private retryTimer: ReturnType<typeof setInterval> | null = null;
  private shownSel: string | null = null;
  private handAt = 0;
  private ownScrollUntil = 0;
  private readonly io: IntersectionObserver | null =
    typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
          (entries) => {
            for (const en of entries) {
              const key = (en.target as HTMLElement).dataset.key ?? "";
              if (!en.isIntersecting) {
                this.nearKeys.delete(key);
                continue;
              }
              this.nearKeys.add(key);
              const e = this.byKey.get(key);
              if (e) this.want(e);
            }
            this.syncTimer();
          },
          { rootMargin: "300px" },
        );

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("wheel", this.onPageInput, { passive: true });
    window.addEventListener("touchmove", this.onPageInput, { passive: true });
    window.addEventListener("pointerdown", this.onPageInput, { passive: true });
    window.addEventListener("scroll", this.onPageInput, { passive: true });
    window.addEventListener("online", this.onBack);
    document.addEventListener("visibilitychange", this.onVisible);
    this.startOpening();
    // Observing again after a disconnect: the tiles are only observed from updated().
    this.requestUpdate();
  }

  override render() {
    const groups: { hour: number; items: FrigateEvent[] }[] = [];
    for (const e of this.events ?? []) {
      const hour = new Date(e.start * 1000).getHours();
      this.byKey.set(eventKey(e), e);
      const last = groups.at(-1);
      if (last && last.hour === hour) last.items.push(e);
      else groups.push({ hour, items: [e] });
    }
    return html`
      <div
        class="list"
        @wheel=${this.hand}
        @touchmove=${this.hand}
        @pointerdown=${this.hand}
      >
        ${
          this.note
            ? html`<div class="note ${this.note === t.loading ? "wait" : ""}">${this.note}</div>`
            : groups.map(
                (g) => html`
                  <h3>${pad(g.hour)}:00</h3>
                  <div class="grid">${g.items.map((e) => this.tile(e))}</div>
                `,
              )
        }
      </div>
    `;
  }

  override updated(changed: PropertyValues): void {
    if (changed.has("events") || changed.has("listKey")) this.dropGone();
    for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".tile")) {
      const key = el.dataset.key ?? "";
      this.io?.observe(el);
      const e = this.byKey.get(key);
      if (e && !this.io) this.want(e);
    }
    this.syncTimer();
    if (changed.has("listKey") && changed.get("listKey") !== undefined)
      this.alignStart();
    const shown = (this.events?.length ?? 0) > 0 || Boolean(this.note);
    if (this.opening && this.opening.timer === null && shown)
      this.opening.timer = setTimeout(this.endOpening, OPENING_MS);
    if (this.follow && this.selected !== this.shownSel) {
      this.shownSel = this.selected;
      if (Date.now() - this.handAt > HAND_MS) this.reveal();
    }
  }

  private tile(e: FrigateEvent) {
    const key = eventKey(e);
    const on = key === this.selected;
    const flag = this.flagged?.has(key) === true;
    const url = this.urls.get(key)?.url;
    const name = t.labelNames[e.label] ?? e.label;
    const named = e.label === "person" ? who(e) : "";
    const clock = new Date(e.start * 1000);
    const stamp = `${pad(clock.getHours())}:${pad(clock.getMinutes())}:${pad(clock.getSeconds())}`;
    const aria = [
      t.eventAria(name, stamp),
      named || (e.label === "person" ? t.labelNames.person : ""),
      flag ? this.flagLabel : "",
    ]
      .filter(Boolean)
      .join(", ");
    return html`
      <button
        type="button"
        class="tile ${on ? "on" : ""} ${flag ? "flag" : ""}"
        data-key=${key}
        aria-label=${aria}
        aria-current=${on ? "true" : nothing}
        @click=${() => this.pick(e)}
      >
        ${
          url
            ? html`<img
                alt=""
                src=${url}
                @load=${() => this.onImageLoad(e, url)}
                @error=${() => this.onImageError(e, url)}
              />`
            : nothing
        }
        <span class="tags">
          ${named ? html`<span>${named}</span>` : nothing}
          ${flag ? html`<span class="rl">${this.flagLabel}</span>` : nothing}
        </span>
        <span class="type">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d=${ICONS[e.label] ?? mdiMotionSensor}></path>
          </svg>
        </span>
        <span class="info">
          <span>${duration(e)}</span>
          <span>${stamp}</span>
        </span>
      </button>
    `;
  }

  private thumbOf(e: FrigateEvent): Thumb {
    const key = eventKey(e);
    let t = this.urls.get(key);
    if (!t) {
      t = {
        url: null,
        loaded: false,
        kind: e.hasSnapshot ? "snapshot" : "thumbnail",
        fails: 0,
        errors: 0,
        nextAt: null,
        started: null,
        seq: 0,
        ctl: null,
        again: false,
      };
      this.urls.set(key, t);
    }
    return t;
  }

  // Signs a link, then downloads the whole picture. A reply of an older try is ignored.
  private attempt(e: FrigateEvent, t: Thumb): void {
    if (t.started !== null) return;
    t.seq += 1;
    const seq = t.seq;
    const ctl = new AbortController();
    t.ctl = ctl;
    t.started = Date.now();
    t.nextAt = null;
    const key = eventKey(e);
    this.image(e, t.kind).then(
      (url) => {
        if (t.seq !== seq) return;
        return this.pictures
          .load({
            key,
            url,
            gone: ctl.signal,
            near: () => this.near(key),
            inView: () => this.inView(key),
          })
          .then(
            (blob) => {
              if (t.seq !== seq) {
                releasePicture(blob);
                return;
              }
              releasePicture(t.url);
              t.url = blob;
              this.requestUpdate();
            },
            (err: unknown) => this.picFailed(e, t, seq, err),
          );
      },
      () => {
        if (t.seq === seq) this.failed(e, t, true);
      },
    );
    this.syncTimer();
  }

  // A download that did not give a whole picture. A stall or the time limit waits like a failure
  // without error; a gone or left tile gives up quietly.
  private picFailed(
    e: FrigateEvent,
    t: Thumb,
    seq: number,
    err: unknown,
  ): void {
    if (t.seq !== seq) return;
    const reason = err instanceof PictureError ? err.reason : "network";
    if (reason === "gone" || reason === "left") {
      t.seq += 1;
      t.started = null;
      t.ctl = null;
      this.syncTimer();
      return;
    }
    this.failed(e, t, reason !== "stall" && reason !== "total");
  }

  // Starts a try for a tile without a loaded picture, once its wait is over and it is near the view.
  private want(e: FrigateEvent): void {
    const t = this.thumbOf(e);
    if (t.loaded || t.started !== null) return;
    if (t.nextAt !== null && Date.now() < t.nextAt) return;
    this.attempt(e, t);
  }

  // Every failure waits, then signs again. An error twice on a snapshot switches to the thumbnail, and back.
  private failed(e: FrigateEvent, t: Thumb, error: boolean): void {
    t.seq += 1;
    t.started = null;
    t.ctl = null;
    t.fails += 1;
    if (error) {
      t.errors += 1;
      if (e.hasSnapshot && t.errors >= 2) {
        t.kind = t.kind === "snapshot" ? "thumbnail" : "snapshot";
        t.errors = 0;
      }
    }
    const key = eventKey(e);
    if (t.again) {
      // The page or the connection came back: no wait.
      t.again = false;
      t.nextAt = null;
      if (this.near(key)) this.want(e);
    } else t.nextAt = Date.now() + retryDelayMs(t.fails);
    this.requestUpdate();
    this.syncTimer();
  }

  private onImageError(e: FrigateEvent, url: string): void {
    const t = this.urls.get(eventKey(e));
    if (!t || t.url !== url) return;
    releasePicture(t.url);
    t.url = null;
    t.loaded = false;
    this.failed(e, t, true);
  }

  // A loaded picture starts a new count of failures.
  private onImageLoad(e: FrigateEvent, url: string): void {
    const t = this.urls.get(eventKey(e));
    if (!t || t.url !== url) return;
    t.loaded = true;
    t.fails = 0;
    t.errors = 0;
    t.started = null;
    t.nextAt = null;
    this.syncTimer();
  }

  // A day or camera change drops the tiles whose events are gone, and their pictures.
  private dropGone(): void {
    const current = new Set((this.events ?? []).map((e) => eventKey(e)));
    for (const [key, t] of this.urls) {
      if (current.has(key)) continue;
      this.release(t);
      this.urls.delete(key);
    }
  }

  // Ends a tile's try and frees its picture.
  private release(t: Thumb): void {
    t.seq += 1;
    t.ctl?.abort();
    t.ctl = null;
    t.started = null;
    releasePicture(t.url);
    t.url = null;
  }

  // On screen now, not only near: such tiles download first.
  private inView(key: string): boolean {
    const el = this.renderRoot.querySelector<HTMLElement>(
      `.tile[data-key="${CSS.escape(key)}"]`,
    );
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      r.bottom > 0 &&
      r.top < window.innerHeight &&
      r.right > 0 &&
      r.left < window.innerWidth
    );
  }

  // Tries again at once: the connection or the page came back, so the waits start over.
  // Downloads that stalled for KICK_IDLE_MS are cut short and start again at once.
  private retryNow(): void {
    for (const key of this.pictures.abortIdle(KICK_IDLE_MS)) {
      const t = this.urls.get(key);
      if (t) t.again = true;
    }
    for (const [key, t] of this.urls) {
      if (t.loaded || t.started !== null || t.nextAt === null) continue;
      t.fails = 0;
      t.errors = 0;
      t.nextAt = null;
      const e = this.byKey.get(key);
      if (e && this.near(key)) this.want(e);
    }
    this.syncTimer();
  }

  // Without an observer every tile counts as near.
  private near(key: string): boolean {
    return this.io === null || this.nearKeys.has(key);
  }

  private tick(): void {
    if (this.hidden || document.hidden) {
      this.syncTimer();
      return;
    }
    for (const key of this.urls.keys()) {
      const e = this.byKey.get(key);
      if (e && this.near(key)) this.want(e);
    }
    this.syncTimer();
  }

  // One timer, only while a request is in flight, a wait runs or a near retry is due; stopped when hidden or disconnected.
  private syncTimer(): void {
    const now = Date.now();
    const busy = [...this.urls].some(
      ([key, t]) =>
        t.started !== null ||
        (t.nextAt !== null && (t.nextAt > now || this.near(key))),
    );
    const run = busy && this.isConnected && !this.hidden && !document.hidden;
    if (run && this.retryTimer === null)
      this.retryTimer = setInterval(() => this.tick(), RETRY_TICK_MS);
    else if (!run) this.stopTimer();
  }

  private stopTimer(): void {
    if (this.retryTimer !== null) clearInterval(this.retryTimer);
    this.retryTimer = null;
  }

  // Scrolls the page to the selected tile only while the card is partly on screen.
  private reveal(): void {
    this.endOpening();
    if (!this.cardVisible()) return;
    const on = this.renderRoot.querySelector<HTMLElement>(".tile.on");
    const calm = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    this.ownScrollUntil = Date.now() + OWN_SCROLL_MS;
    on?.scrollIntoView?.({
      block: "nearest",
      behavior: calm ? "auto" : "smooth",
    });
  }

  private cardVisible(): boolean {
    const host = (this.getRootNode() as ShadowRoot).host ?? this;
    const card = host.getBoundingClientRect();
    return card.bottom > 0 && card.top < window.innerHeight;
  }

  // A new day or camera opens at the list's start, not at the old scroll depth.
  private alignStart(): void {
    if (this.hidden || !this.cardVisible()) return;
    const line = Number.parseFloat(getComputedStyle(this).scrollMarginTop) || 0;
    if (this.getBoundingClientRect().top >= line - 1) return;
    this.ownScrollUntil = Date.now() + OWN_SCROLL_MS;
    this.scrollIntoView({ block: "start", behavior: "instant" });
  }

  private readonly onBack = (): void => this.retryNow();

  // The card's frame holds the measured heights (--pk, --th, --sk) that set the list's line.
  private frameEl(): HTMLElement | null {
    const root = this.getRootNode();
    return root instanceof ShadowRoot
      ? root.querySelector<HTMLElement>(".frame")
      : null;
  }

  // Keeps the list at its start while the page settles; a restored scroll position moves it.
  private startOpening(): void {
    this.endOpening();
    const o: Opening = { timer: null, ro: null, mo: null };
    this.opening = o;
    if (typeof ResizeObserver !== "undefined") {
      o.ro = new ResizeObserver(() => this.openAlign());
      o.ro.observe(this);
      o.ro.observe(document.documentElement);
    }
    const frame = this.frameEl();
    if (frame && typeof MutationObserver !== "undefined") {
      o.mo = new MutationObserver(() => this.openAlign());
      o.mo.observe(frame, { attributes: true, attributeFilter: ["style"] });
    }
    window.addEventListener("scroll", this.onOpenScroll, { passive: true });
    for (const type of USER_INPUT)
      window.addEventListener(type, this.endOpening, { passive: true });
  }

  // Ends the opening: user input, a reveal, the timer or a disconnect.
  private readonly endOpening = (): void => {
    const o = this.opening;
    if (!o) return;
    this.opening = null;
    if (o.timer !== null) clearTimeout(o.timer);
    o.ro?.disconnect();
    o.mo?.disconnect();
    window.removeEventListener("scroll", this.onOpenScroll);
    for (const type of USER_INPUT)
      window.removeEventListener(type, this.endOpening);
  };

  private readonly onOpenScroll = (): void => this.openAlign();

  // Aligns only once the card has measured all three heights; a line from partial values is wrong.
  private openAlign(): void {
    if (!this.opening) return;
    const frame = this.frameEl();
    if (!frame) return;
    for (const name of ["--pk", "--th", "--sk"])
      if (!frame.style.getPropertyValue(name)) return;
    this.alignStart();
  }

  private readonly onVisible = (): void => {
    if (document.hidden) this.syncTimer();
    else this.retryNow();
  };

  private readonly hand = (): void => {
    this.handAt = Date.now();
  };

  // The user's wheel, touch, press or page scroll counts as a hand on the page.
  private readonly onPageInput = (): void => {
    if (Date.now() >= this.ownScrollUntil) this.hand();
  };

  override disconnectedCallback(): void {
    window.removeEventListener("wheel", this.onPageInput);
    window.removeEventListener("touchmove", this.onPageInput);
    window.removeEventListener("pointerdown", this.onPageInput);
    window.removeEventListener("scroll", this.onPageInput);
    window.removeEventListener("online", this.onBack);
    document.removeEventListener("visibilitychange", this.onVisible);
    this.stopTimer();
    this.endOpening();
    // Pictures are released; after a reconnect they load again.
    for (const t of this.urls.values()) this.release(t);
    this.urls.clear();
    this.io?.disconnect();
    super.disconnectedCallback();
  }

  private pick(e: FrigateEvent): void {
    this.dispatchEvent(new CustomEvent("event-pick", { detail: e }));
  }
}

if (!customElements.get("lbc-event-list")) {
  customElements.define("lbc-event-list", LbcEventList);
}
