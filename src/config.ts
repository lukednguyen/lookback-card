import type { SuspectRule } from "./events/rules";
import { FRIGATE_INSTANCE } from "./ha";
import { vi } from "./strings";

// One camera as written in the card YAML. The single form uses the top-level keys.
export interface CameraConfig {
  camera?: string;
  entity?: string;
  name?: string;
  sub?: string;
  sub_stream?: string;
  delay?: number;
  rec_delay?: number;
}

// Optional flag for persons who enter one zone and do not reach another. Off unless both zones are set.
export interface SuspectConfig {
  from_zone?: string;
  without_zone?: string;
  since?: number;
  label?: string;
}

export interface CardConfig extends CameraConfig {
  type: string;
  instance_id?: string;
  // A numeric string is accepted too, as YAML may quote it.
  thumb_interval?: number | string;
  // Shows the timing readout over the picture.
  debug?: boolean;
  cameras?: CameraConfig[];
  suspect?: SuspectConfig;
  // Keys this card does not use are accepted and ignored.
  [key: string]: unknown;
}

export interface Camera {
  camera: string;
  entity: string;
  name?: string;
  sub: string;
  // Seconds behind now for the live view.
  delay: number;
  // Seconds behind wall time for recordings; defaults to delay.
  recDelay: number;
}

export interface Settings {
  instanceId: string;
  thumbInterval: number;
  debug: boolean;
  cameras: Camera[];
}

const REQUIRED = "lookback-card: camera is required";
const CONFIG_REQUIRED = "lookback-card: config must be an object";
const DEFAULT_THUMB_S = 8;
const MIN_THUMB_S = 5;
const DEFAULT_DELAY_S = 0.5;

export function normalizeConfig(config: CardConfig): Settings {
  if (typeof config !== "object" || config === null)
    throw new Error(CONFIG_REQUIRED);
  const list = config.cameras?.length ? config.cameras : [config];
  const cameras = list.map((c) => toCamera(c, config));
  const seen = new Set<string>();
  for (const c of cameras) {
    if (seen.has(c.camera))
      throw new Error(`lookback-card: camera ${c.camera} is listed twice`);
    seen.add(c.camera);
  }
  return {
    instanceId: config.instance_id || FRIGATE_INSTANCE,
    thumbInterval: thumbSeconds(config.thumb_interval),
    debug: config.debug === true,
    cameras,
  };
}

// A missing value gives the default; any other value must be a number of seconds, or a numeric string.
function thumbSeconds(v: unknown): number {
  if (v === undefined || v === null) return DEFAULT_THUMB_S;
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n))
    throw new Error(
      "lookback-card: thumb_interval must be a number of seconds",
    );
  return Math.max(MIN_THUMB_S, n);
}

// The optional suspect flag; null unless both zones are set.
export function normalizeSuspect(config: CardConfig): SuspectRule | null {
  const c = config.suspect;
  if (
    !c ||
    typeof c.from_zone !== "string" ||
    typeof c.without_zone !== "string"
  )
    return null;
  return {
    fromZone: c.from_zone,
    withoutZone: c.without_zone,
    since: seconds(c.since, 0),
    label: c.label || vi.suspect,
  };
}

function toCamera(c: CameraConfig, card: CardConfig): Camera {
  if (typeof c.camera !== "string" || c.camera === "")
    throw new Error(REQUIRED);
  const delay = seconds(c.delay ?? card.delay, DEFAULT_DELAY_S);
  return {
    camera: c.camera,
    entity: c.entity || `camera.${c.camera}`,
    name: c.name || undefined,
    sub: c.sub || c.sub_stream || `${c.camera}_sub`,
    delay,
    recDelay: seconds(c.rec_delay ?? card.rec_delay, delay),
  };
}

// A value that is not a finite number gives the fallback.
function seconds(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
