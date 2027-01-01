import { type HomeAssistant, pathPart, signedUrl } from "../ha";
import { dayStart, nextDay } from "../recordings/pieces";
import { type FrigateEvent, parseEvents } from "./parse";

export const SIGN_S = 7200;
// Signing calls in flight at once; the rest wait their turn.
const SIGN_AT_ONCE = 3;
// A signing call that has not answered by then frees its slot; its late reply is ignored.
const SIGN_TIMEOUT_MS = 20_000;

export type ImageKind = "snapshot" | "thumbnail";
// The snapshot is asked at tile size, not at full size.
const SNAPSHOT_QUERY = "?height=270&quality=70";

// Events of one camera, cached per local day. Today is asked again on every call.
export class EventStore {
  private readonly cache = new Map<number, FrigateEvent[]>();
  private readonly hass: () => HomeAssistant | undefined;
  private readonly instanceId: string;
  private readonly camera: string;
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  private disposed = false;

  constructor(
    hass: () => HomeAssistant | undefined,
    instanceId: string,
    camera: string,
  ) {
    this.hass = hass;
    this.instanceId = instanceId;
    this.camera = camera;
  }

  // Events cached for a day, or undefined before the first load.
  peek(day: number): FrigateEvent[] | undefined {
    return this.cache.get(day);
  }

  // Every cached event of every loaded day.
  all(): FrigateEvent[] {
    return [...this.cache.values()].flat();
  }

  // Newest first. A reply for a disposed store is not cached.
  async day(day: number): Promise<FrigateEvent[]> {
    const cached = this.cache.get(day);
    if (cached && day !== dayStart(Date.now() / 1000)) return cached;
    const reply = await this.api().callWS<unknown>({
      type: "frigate/events/get",
      instance_id: this.instanceId,
      cameras: [this.camera],
      has_clip: true,
      limit: 1000,
      after: Math.floor(day),
      before: Math.floor(nextDay(day)),
    });
    const list = parseEvents(reply)
      .filter((e) => e.start >= day)
      .sort(
        (a, b) => b.start - a.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
    if (!this.disposed) this.cache.set(day, list);
    return list;
  }

  // Signed URL of the event's snapshot, or its thumbnail. At most SIGN_AT_ONCE calls run together.
  async image(
    e: FrigateEvent,
    kind: ImageKind = e.hasSnapshot ? "snapshot" : "thumbnail",
  ): Promise<string> {
    const size = kind === "snapshot" ? SNAPSHOT_QUERY : "";
    const path = `/api/frigate/${pathPart(this.instanceId)}/${kind}/${pathPart(e.id)}${size}`;
    while (this.active >= SIGN_AT_ONCE)
      await new Promise<void>((done) => this.waiting.push(done));
    this.active += 1;
    let freed = false;
    const free = (): void => {
      if (freed) return;
      freed = true;
      this.active -= 1;
      this.waiting.shift()?.();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<string>((resolve, reject) => {
        timer = setTimeout(() => {
          free();
          reject(new Error("lookback-card: signing timed out"));
        }, SIGN_TIMEOUT_MS);
        signedUrl(this.api(), path, SIGN_S).then(resolve, reject);
      });
    } finally {
      clearTimeout(timer);
      free();
    }
  }

  dispose(): void {
    this.disposed = true;
  }

  private api(): HomeAssistant {
    const hass = this.hass();
    if (!hass) throw new Error("lookback-card: not ready");
    return hass;
  }
}
