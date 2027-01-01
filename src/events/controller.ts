import type { HomeAssistant } from "../ha";
import { dayStart, listDay } from "../recordings/pieces";
import { vi } from "../strings";
import { type Link, readLink, stripLink } from "../url";
import type { FrigateEvent } from "./parse";
import {
  eventAt,
  eventKey,
  isSuspect,
  type Mark,
  passes,
  type SuspectRule,
  TappedEvent,
  who,
} from "./rules";
import { EventStore, type ImageKind } from "./store";

const REFRESH_MS = 30000;
// The event on screen counts as this long, in seconds, even when it is shorter.
const SHOWN_MIN_S = 3;
// Picking an event starts this many seconds before it.
const PICK_LEAD_S = 3;
// An alert link starts this many seconds before its time.
const ALERT_LEAD_S = 8;
// Times this close to now are live, as in the playback.
const LIVE_EDGE_S = 25;

export interface EventsHost {
  hass(): HomeAssistant | undefined;
  seek(at: number): void;
  goLive(): void;
  changed(): void;
  flash(text: string): void;
  cameras(): string[];
  // Name of the camera on screen, "" when none.
  current(): string;
  selectCamera(name: string): void;
  // The recording index: ready once its summary is loaded.
  recordings(): { ready: boolean; min: number | null };
}

// Events of the shown day for the selected camera, and the alert link. Owns the store and the 30 s refresh of today.
export class EventsController {
  private readonly host: EventsHost;
  private store: EventStore | null = null;
  private key = "";
  private day = 0;
  private dayList: FrigateEvent[] = [];
  private loading = false;
  private failed = false;
  private rule: SuspectRule | null = null;
  // Name the list is filtered to; "" for all.
  private picked = "";
  // Marks are rebuilt only when the events or the rule change.
  private marksCache: Mark[] | null = null;
  private gen = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  // Midnight of today at the last day check, and whether the last check came while live.
  private seenToday = 0;
  private liveNow = false;
  // Link from the address, shown as the "Xem cảnh báo" button.
  private alert: Link | null = null;
  // Link waiting to jump once its camera's recordings are ready.
  private pending: Link | null = null;
  // Key of the event on screen, or null.
  selectedKey: string | null = null;
  // The event tapped in the list; marked at once and until the time leaves it.
  private readonly tapped = new TappedEvent();

  constructor(host: EventsHost) {
    this.host = host;
  }

  // The shown day's events, after the filter. Empty while failed.
  get events(): FrigateEvent[] {
    if (this.failed) return [];
    return this.dayList.filter((e) => passes(e, this.picked));
  }

  // Every loaded event that passes the filter, as timeline bars.
  get marks(): Mark[] {
    if (this.marksCache === null) {
      const all = this.store?.all() ?? [];
      const now = Date.now() / 1000;
      this.marksCache = all
        .filter((e) => passes(e, this.picked))
        .map((e) => ({
          key: eventKey(e),
          start: e.start,
          end: e.end,
          flagged: isSuspect(e, all, this.rule, now),
        }));
    }
    return this.marksCache;
  }

  get filter(): string {
    return this.picked;
  }

  // Names of the persons seen in any loaded day, for the filter dialog.
  get names(): string[] {
    const names = new Set<string>();
    for (const e of this.store?.all() ?? []) {
      const name = who(e);
      if (e.label === "person" && name !== "") names.add(name);
    }
    return [...names].sort();
  }

  setFilter(name: string): void {
    this.picked = name;
    this.marksCache = null;
    this.host.changed();
  }

  // Keys of the flagged events, for the list.
  get flagged(): Set<string> {
    return new Set(this.marks.filter((m) => m.flagged).map((m) => m.key));
  }

  get flagLabel(): string {
    return this.rule?.label ?? vi.suspect;
  }

  // Text in place of the list: loading, failure or no match. Empty when there are events.
  get note(): string {
    if (this.failed) return vi.eventsFailed;
    if (this.loading && this.dayList.length === 0) return vi.loading;
    if (this.dayList.length === 0) return vi.noEvents;
    if (this.events.length === 0) return vi.noMatchingEvents;
    return "";
  }

  // The alert button shows for a link to the camera on screen.
  get alertShown(): boolean {
    return this.alert !== null && this.alert.camera === this.host.current();
  }

  // Fetches an image through the store. Rejects before the camera is set.
  readonly image = (e: FrigateEvent, kind?: ImageKind): Promise<string> => {
    const store = this.store;
    if (!store) return Promise.reject(new Error("lookback-card: not ready"));
    return store.image(e, kind);
  };

  setRule(rule: SuspectRule | null): void {
    this.rule = rule;
    this.marksCache = null;
  }

  setCamera(instanceId: string, camera: string): void {
    const key = `${instanceId}|${camera}`;
    if (key === this.key) return;
    this.key = key;
    this.store?.dispose();
    this.store = new EventStore(() => this.host.hass(), instanceId, camera);
    this.gen += 1;
    this.day = 0;
    this.dayList = [];
    this.loading = false;
    this.failed = false;
    this.selectedKey = null;
    this.marksCache = null;
    this.tapped.clear();
  }

  // The user's seek, skip, live or alert drops the tapped event.
  clearPick(): void {
    this.tapped.clear();
  }

  // Today refreshes every 30 s while the card is visible.
  show(): void {
    if (this.timer === null)
      this.timer = setInterval(() => this.refreshToday(), REFRESH_MS);
    if (this.liveNow && this.rollDay(Date.now() / 1000, true)) return;
    if (this.day !== 0) void this.load(this.day);
  }

  hide(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  // Reads the alert link from the address once the cameras are known, then strips it from the address.
  nav(): void {
    const cameras = this.host.cameras();
    if (cameras.length === 0) return;
    const search = window.location.search;
    const params = new URLSearchParams(search);
    if (!params.has("cam") && !params.has("t")) return;
    const link = readLink(search, cameras, Date.now() / 1000);
    const url = `${window.location.pathname}${stripLink(search)}${window.location.hash}`;
    history.replaceState(history.state, "", url);
    if (!link) return;
    // The link only selects its camera and shows the alert pill; the jump waits for the pill tap.
    if (link.t === null) {
      this.alert = null;
      this.pending = null;
    } else this.alert = { camera: link.camera, t: link.t };
    if (link.camera !== this.host.current())
      this.host.selectCamera(link.camera);
    else this.host.goLive();
    this.host.changed();
  }

  // The alert pill: jumps to the link's time, or waits for the summary when it has not loaded yet.
  alertNow(): void {
    const link = this.alert;
    if (!link) return;
    this.tapped.clear();
    if (!this.host.recordings().ready) {
      this.pending = link;
      return;
    }
    this.jump(link);
  }

  // Called with the shown time: loads the day when it changes and follows the event on screen.
  // Going live keeps the list on its day; a played time moves it, as the old card did.
  follow(time: number, live: boolean): void {
    this.tryPending();
    this.liveNow = live;
    this.rollDay(time, live);
    const store = this.store;
    if (!store) return;
    const now = Date.now() / 1000;
    const on =
      this.tapped.at(this.events, time, now, SHOWN_MIN_S) ??
      eventAt(this.events, time, now, SHOWN_MIN_S);
    const key = on ? eventKey(on) : null;
    if (key === this.selectedKey) return;
    this.selectedKey = key;
    this.host.changed();
  }

  // The day the list shows; the day row and the date button show it too.
  get shownDay(): number {
    return this.day;
  }

  // A day picked from the day row or the calendar: the list shows it, the playback follows.
  pickDay(day: number): void {
    this.showDay(day);
  }

  private showDay(day: number): void {
    if (day === this.day) return;
    this.day = day;
    this.tapped.clear();
    this.dayList = this.store?.peek(day) ?? [];
    this.failed = false;
    void this.load(day);
  }

  // A list tap: the event is selected at once, and the playback seeks to just before it.
  pick(e: FrigateEvent): void {
    this.tapped.set(e);
    this.selectedKey = eventKey(e);
    this.host.seek(e.start - PICK_LEAD_S);
    this.host.changed();
  }

  // A tapped pill waits for the recordings summary, then jumps.
  private tryPending(): void {
    const link = this.pending;
    if (!link || link.camera !== this.host.current()) return;
    if (!this.host.recordings().ready) return;
    this.pending = null;
    this.jump(link);
  }

  private jump(link: Link): void {
    const at = link.t - ALERT_LEAD_S;
    const wait = Math.ceil(at - (Date.now() / 1000 - LIVE_EDGE_S));
    if (wait > 0) {
      this.host.flash(vi.alertNotReady(wait));
      return;
    }
    const min = this.host.recordings().min;
    this.alert = null;
    this.tapped.clear();
    if (min !== null && link.t < min) {
      this.host.flash(vi.alertGone);
      this.host.changed();
      return;
    }
    this.host.seek(at);
    this.host.changed();
  }

  // Midnight moves a live list on to the new today; the 30 s tick and show() both check it.
  private rollDay(time: number, live: boolean): boolean {
    const today = dayStart(Date.now() / 1000);
    const day = listDay(this.day, time, live, this.seenToday, today);
    this.seenToday = today;
    if (day === this.day) return false;
    this.showDay(day);
    return true;
  }

  private refreshToday(): void {
    if (this.liveNow && this.rollDay(Date.now() / 1000, true)) return;
    if (this.day !== 0 && this.day === dayStart(Date.now() / 1000))
      void this.load(this.day);
  }

  private async load(day: number): Promise<void> {
    const store = this.store;
    if (!store) return;
    this.gen += 1;
    const gen = this.gen;
    this.loading = store.peek(day) === undefined;
    this.host.changed();
    try {
      const list = await store.day(day);
      if (gen !== this.gen) return;
      this.dayList = list;
      this.failed = false;
      this.marksCache = null;
    } catch (err) {
      if (gen !== this.gen) return;
      this.failed = true;
      console.error("lookback-card", err);
    }
    this.loading = false;
    this.host.changed();
  }
}
