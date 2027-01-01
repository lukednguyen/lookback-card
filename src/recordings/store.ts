import { type HomeAssistant, signedUrl } from "../ha";
import { parseRecordings, parseSummary, type Span } from "./parse";
import { dayStart, hoursFromSummary, mergeHour, type Piece } from "./pieces";

const HOUR_S = 3600;
const SIGN_S = 7200;
// A failed hour is asked again after this long.
const RETRY_HOUR_MS = 10_000;
// An hour read this long after its end is final: Frigate has saved its last files by then.
const FINAL_S = 90;
// A hour that is not final is read again when its last read is this old.
const REREAD_S = 30;
// Frigate saves files 10 to 30 s late: an empty first minute of an hour is not a stop.
const NEW_HOUR_S = 60;

// Recording index of one camera: which hours have footage and their runs. Hours are fetched one at a time.
export class RecordingStore {
  readonly hours = new Map<number, Piece[] | null>();
  version = 0;
  private readonly hass: () => HomeAssistant | undefined;
  private readonly instanceId: string;
  private readonly camera: string;
  private readonly onChange: () => void;
  private readonly queued = new Set<number>();
  // Hours that came as full hours from the summary: final without a read.
  private readonly full = new Set<number>();
  // Wall time (s) of the last read of each hour.
  private readonly readAt = new Map<number, number>();
  private readonly retries = new Set<ReturnType<typeof setTimeout>>();
  private queue: Promise<void> = Promise.resolve();
  private summary: Promise<void> | null = null;
  private loaded = false;
  private disposed = false;

  constructor(
    hass: () => HomeAssistant | undefined,
    instanceId: string,
    camera: string,
    onChange: () => void,
  ) {
    this.hass = hass;
    this.instanceId = instanceId;
    this.camera = camera;
    this.onChange = onChange;
  }

  // True once the day summary has loaded.
  get ready(): boolean {
    return this.loaded;
  }

  // Start of the earliest hour with footage, or null when nothing is recorded.
  get min(): number | null {
    let first: number | null = null;
    for (const [h, pieces] of this.hours) {
      const has = pieces === null || pieces.length > 0;
      if (has && (first === null || h < first)) first = h;
    }
    if (first === null) return null;
    return this.hours.get(first)?.[0]?.[0] ?? first;
  }

  // Asks for the day summary once. A failed call can be retried.
  load(): Promise<void> {
    this.summary ??= this.fetchSummary().catch((err: unknown) => {
      this.summary = null;
      throw err;
    });
    return this.summary;
  }

  // Asks for the day summary again; hours are replaced by the new summary.
  refresh(): Promise<void> {
    this.summary = null;
    return this.load();
  }

  // Queues the reads of the hours of [from, to], up to now, that are unknown or not final and old.
  ensure(from: number, to: number): void {
    if (!this.loaded || this.disposed) return;
    const now = Date.now() / 1000;
    for (
      let h = Math.floor(from / HOUR_S) * HOUR_S;
      h <= Math.min(to, now);
      h += HOUR_S
    )
      this.want(h, now);
  }

  async recordings(after: number, before: number): Promise<Span[]> {
    const reply = await this.api().callWS<unknown>({
      type: "frigate/recordings/get",
      instance_id: this.instanceId,
      camera: this.camera,
      after,
      before,
    });
    return parseRecordings(reply);
  }

  // A signed URL that lasts 7200 s.
  async sign(path: string): Promise<string> {
    return signedUrl(this.api(), path, SIGN_S);
  }

  // Local day starts that have footage, ascending.
  days(): number[] {
    const starts = new Set<number>();
    for (const [h, pieces] of this.hours)
      if (pieces === null || pieces.length > 0) starts.add(dayStart(h));
    return [...starts].sort((a, b) => a - b);
  }

  // Late replies after dispose are ignored, and pending retry timers are cleared.
  dispose(): void {
    this.disposed = true;
    for (const timer of this.retries) clearTimeout(timer);
    this.retries.clear();
  }

  private api(): HomeAssistant {
    const hass = this.hass();
    if (!hass) throw new Error("lookback-card: not ready");
    return hass;
  }

  private async fetchSummary(): Promise<void> {
    const reply = await this.api().callWS<unknown>({
      type: "frigate/recordings/summary",
      instance_id: this.instanceId,
      camera: this.camera,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    if (this.disposed) return;
    // A refresh keeps the pieces of an hour it only lists as partial.
    for (const [h, pieces] of hoursFromSummary(parseSummary(reply))) {
      if (pieces !== null) {
        this.full.add(h);
        this.hours.set(h, pieces);
      } else if (this.hours.get(h) === undefined) this.hours.set(h, null);
    }
    this.loaded = true;
    this.changed();
  }

  private want(h: number, now: number): void {
    if (this.full.has(h) || this.queued.has(h)) return;
    const read = this.readAt.get(h);
    if (read === undefined) {
      this.enqueue(h);
      return;
    }
    if (read >= h + HOUR_S + FINAL_S) return;
    if (now - read >= REREAD_S) this.enqueue(h);
  }

  // Reads run one after the other: a hour is queued once until its read ends.
  private enqueue(h: number): void {
    this.queued.add(h);
    this.queue = this.queue.then(() => this.fetchHour(h));
  }

  private async fetchHour(h: number): Promise<void> {
    try {
      const now = Date.now() / 1000;
      const spans = await this.recordings(
        h,
        Math.floor(Math.min(h + HOUR_S, now)),
      );
      if (this.disposed) return;
      this.show(h, this.pieces(spans, h, now), now);
      this.queued.delete(h);
    } catch (err) {
      console.error("lookback-card", err);
      // Free the hour after a pause, so ensure() asks again without a tight loop.
      const timer = setTimeout(() => {
        this.retries.delete(timer);
        this.queued.delete(h);
      }, RETRY_HOUR_MS);
      this.retries.add(timer);
    }
  }

  // A hour's pieces from its reply. An empty first minute keeps the band of the hour before.
  private pieces(spans: Span[], h: number, now: number): Piece[] {
    if (spans.length === 0 && now - h < NEW_HOUR_S) {
      const last = this.hours.get(h - HOUR_S)?.at(-1);
      if (last && last[1] >= h) return [[h, h + HOUR_S]];
    }
    return mergeHour(spans, h, now);
  }

  // Stores a read; the pieces are replaced only when they differ, so a re-read does not blank the hour.
  private show(h: number, pieces: Piece[], now: number): void {
    this.readAt.set(h, now);
    const before = this.hours.get(h);
    if (before !== undefined && before !== null && sameRuns(before, pieces))
      return;
    this.hours.set(h, pieces);
    this.changed();
  }

  private changed(): void {
    if (this.disposed) return;
    this.version += 1;
    this.onChange();
  }
}

function sameRuns(a: Piece[], b: Piece[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
