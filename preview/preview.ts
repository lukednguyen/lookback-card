// Fake Home Assistant for local preview and e2e.
// `?ws=<base>` sends live sockets to <base>. `&direct=1` maps them to <base>/api/ws.
// Without `ws`, sockets go nowhere and the card shows its no-picture state.
// `&cams=4` shows four cameras, `&events=N` N events. `&single=1` shows one camera, `&instance=<id>` sets instance_id, `&thumb=<s>` sets thumb_interval, `&debug=1` shows the readout.
// Other Frigate paths (vod playlists, clips) go over http to the same host as `ws`, so e2e can route them.
// e2e sets `window.__lbcFake` (see FakeHaOptions) before the page loads.
import { LookbackCard } from "../src/card";
import type { HomeAssistant } from "../src/ha";

export interface FakeHaOptions {
  // Recordings have a 200 s hole 700 to 900 s ago.
  gap?: boolean;
  // No recordings at all.
  empty?: boolean;
  // recordings/summary always rejects.
  summaryFail?: boolean;
  // The first n player window calls (recordings/get not starting on a full hour) reject.
  windowFailures?: number;
  // events/get always rejects.
  eventsFail?: boolean;
  // events/get returns no events.
  noEvents?: boolean;
  // The first n signing calls for a picture reject.
  pictureSignFailures?: number;
  // Recordings in 10 s files with 0.04 s between them, and a 60 s hole 320 to 380 s ago.
  files?: boolean;
}

const fake: FakeHaOptions =
  (window as { __lbcFake?: FakeHaOptions }).__lbcFake ?? {};

const params = new URLSearchParams(location.search);
const base = params.get("ws");
const direct = params.get("direct") === "1";
const single = params.get("single") === "1";
const instance = params.get("instance") ?? undefined;
const thumb = params.get("thumb");

type Msg = { type: string; [key: string]: unknown };

const DAY_S = 86400;
const HOUR_S = 3600;
const now = (): number => Date.now() / 1000;
const pad = (n: number): string => String(n).padStart(2, "0");
const ymd = (t: number): string => {
  const d = new Date(t * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Recorded intervals: two days up to 10 s ago, so the last 25 s stay live.
function coverage(): [number, number][] {
  if (fake.empty) return [];
  const t = now();
  const start = t - 2 * DAY_S;
  const end = t - 10;
  if (fake.files) {
    const out: [number, number][] = [];
    for (let s = t - 1200; s < end; s += 10) {
      if (s >= t - 380 && s < t - 320) continue;
      out.push([s, Math.min(s + 9.96, end)]);
    }
    return out;
  }
  if (!fake.gap) return [[start, end]];
  return [
    [start, t - 900],
    [t - 700, end],
  ];
}

// Day summary built from the coverage, hour by hour, in local time.
function summary(): unknown[] {
  const days = new Map<string, unknown[]>();
  const pieces = coverage();
  const first = Math.floor((pieces[0]?.[0] ?? now()) / HOUR_S) * HOUR_S;
  const last = now();
  for (let h = first; h < last; h += HOUR_S) {
    let overlap = 0;
    for (const [s, e] of pieces)
      overlap += Math.max(0, Math.min(e, h + HOUR_S) - Math.max(s, h));
    if (overlap < 1) continue;
    const key = ymd(h);
    const list = days.get(key) ?? [];
    list.push({
      hour: new Date(h * 1000).getHours(),
      duration: Math.floor(overlap),
      events: 0,
    });
    days.set(key, list);
  }
  return [...days].map(([day, hours]) => ({ day, hours }));
}

// Runs between after and before, cut to the coverage.
function spans(after: number, before: number): unknown[] {
  const out: unknown[] = [];
  for (const [s, e] of coverage()) {
    const a = Math.max(s, after);
    const b = Math.min(e, before);
    if (b > a) out.push({ start_time: a, end_time: b });
  }
  return out;
}

// Kinds of event, cycled over the list: label and sub_label.
const KINDS: [string, unknown][] = [
  ["person", ["Lan", 0.9]],
  ["car", null],
  ["cat", null],
  ["person", "unknown"],
];
// Four events a few minutes after the day starts: the day list has them at any clock time.
const EVENT_OFFSET_S = [60, 120, 180, 240];
// `&events=N` gives N events, 15 s apart, for tests that need a long list.
const eventOffsets = (): number[] => {
  const n = Number(params.get("events") ?? 0);
  return n > 0
    ? Array.from({ length: n }, (_, i) => 60 + i * 15)
    : EVENT_OFFSET_S;
};

// `&played=N` adds events N s apart, from 3 s after the page's now minus 600 s, where recording tests
// start playing. Their ids follow the offset events.
const PLAYED_BASE_S = Date.now() / 1000 - 600;
const PLAYED_COUNT = 40;

function events(camera: string, after: number, before: number): unknown[] {
  if (fake.noEvents) return [];
  const out: unknown[] = [];
  const add = (id: string, start: number, i: number): void => {
    const kind = KINDS[i % KINDS.length];
    const label = kind?.[0] ?? "person";
    out.push({
      id,
      camera,
      label,
      sub_label: kind?.[1] ?? null,
      start_time: start,
      end_time: start + 40,
      zones: label === "person" ? ["front_lan_can"] : [],
      has_snapshot: i % 2 === 0,
    });
  };
  eventOffsets().forEach((offset, i) => {
    const start = after + offset;
    if (start < after || start >= before) return;
    add(`ev-${i}`, start, i);
  });
  const every = Number(params.get("played") ?? 0);
  if (every > 0)
    for (let i = 0; i < PLAYED_COUNT; i++) {
      const start = PLAYED_BASE_S + 3 + i * every;
      if (start < after || start >= before) continue;
      add(`pl-${i}`, start, i);
    }
  return out;
}

// Recording and event calls get JSON text, as the integration sends it. Other calls sign the path.
function reply(msg: Msg): unknown {
  if (msg.type === "frigate/recordings/summary")
    return JSON.stringify(summary());
  if (msg.type === "frigate/recordings/get")
    return JSON.stringify(spans(Number(msg.after), Number(msg.before)));
  if (msg.type === "frigate/events/get") {
    const cams = Array.isArray(msg.cameras) ? msg.cameras : [];
    return JSON.stringify(
      events(
        String(cams[0] ?? "front_door"),
        Number(msg.after),
        Number(msg.before),
      ),
    );
  }
  return { path: String(msg.path) };
}

let windowCalls = 0;
let pictureSignFailed = 0;
let pictureLinks = 0;
// Every call the card makes, for e2e to read back (window.__lbcCalls).
const w = window as { __lbcCalls?: Msg[] };
const calls: Msg[] = w.__lbcCalls ?? [];
w.__lbcCalls = calls;

const hass: HomeAssistant = {
  // Each caller types its own reply; the fake answers as above, or fails as the options say.
  callWS: <T>(msg: Msg): Promise<T> => {
    calls.push(msg);
    if (msg.type === "frigate/recordings/summary" && fake.summaryFail)
      return Promise.reject(new Error("summary failed"));
    if (msg.type === "frigate/recordings/get") {
      // The store asks whole hours; the player's window starts anywhere.
      const window = Number(msg.after) % HOUR_S !== 0;
      if (window) {
        windowCalls++;
        if (windowCalls <= (fake.windowFailures ?? 0))
          return Promise.reject(new Error("recordings failed"));
      }
    }
    if (msg.type === "frigate/events/get" && fake.eventsFail)
      return Promise.reject(new Error("events failed"));
    if (
      msg.type === "auth/sign_path" &&
      /\/(thumbnail|snapshot)\//.test(String(msg.path)) &&
      pictureSignFailed < (fake.pictureSignFailures ?? 0)
    ) {
      pictureSignFailed++;
      return Promise.reject(new Error("sign failed"));
    }
    return Promise.resolve(reply(msg) as T);
  },
  states: {
    "camera.front_door": {
      attributes: {
        entity_picture: "/api/camera_proxy/camera.front_door",
        friendly_name: "Front door",
      },
    },
    "camera.back_yard": {
      attributes: {
        entity_picture: "/api/camera_proxy/camera.back_yard",
        friendly_name: "Back yard",
      },
    },
    "camera.cam_c": {
      attributes: {
        entity_picture: "/api/camera_proxy/camera.cam_c",
        friendly_name: "Cam C",
      },
    },
    "camera.cam_d": {
      attributes: {
        entity_picture: "/api/camera_proxy/camera.cam_d",
        friendly_name: "Cam D",
      },
    },
  },
  hassUrl: (path) => {
    if (path.startsWith("/api/camera_proxy/camera.")) {
      // Fake still images, served next to this page.
      const name = path.replace(/^\/api\/camera_proxy\/camera\./, "");
      return `/fake-${name}.svg`;
    }
    // Fake thumbnails and snapshots, served next to this page.
    if (/\/(thumbnail|snapshot)\//.test(path)) {
      // A new link per signing, as Home Assistant gives; the query (the snapshot size) is kept.
      const query = path.includes("?")
        ? `&${path.slice(path.indexOf("?") + 1)}`
        : "";
      return `/fake-front_door.svg?picture=1&n=${pictureLinks++}${query}`;
    }
    if (!path.startsWith("/api/frigate/")) return `http://localhost:9${path}`;
    // Only the live socket paths are websockets; vod playlists, segments and clips are http.
    const live = /\/(go2rtc\/ws|mse)\//.test(path);
    const httpBase = base ? base.replace(/^ws/, "http") : "http://localhost:9";
    if (!live) return `${httpBase}${path}`;
    if (!base) return `ws://localhost:9${path}`;
    if (direct) {
      const query = path.indexOf("?");
      return `${base}/api/ws${query >= 0 ? path.slice(query) : ""}`;
    }
    return base + path.replace(/^\/api\/frigate\/frigate/, "");
  },
};

const host = document.getElementById("host");
if (!host) throw new Error("preview: #host missing");
const card = new LookbackCard();
card.setConfig({
  type: "custom:lookback-card",
  instance_id: instance,
  thumb_interval: thumb ? Number(thumb) : undefined,
  debug: params.get("debug") === "1" || undefined,
  delay: params.get("delay") ? Number(params.get("delay")) : undefined,
  ...(single
    ? { camera: "front_door", entity: "camera.front_door" }
    : {
        cameras: [
          { camera: "front_door", entity: "camera.front_door" },
          { camera: "back_yard", entity: "camera.back_yard" },
          ...(params.get("cams") === "4"
            ? [
                { camera: "cam_c", entity: "camera.cam_c" },
                { camera: "cam_d", entity: "camera.cam_d" },
              ]
            : []),
        ],
      }),
});
card.hass = hass;
host.append(card);
