import { formatStripTime } from "../ui/timeline-math";
import { VERSION } from "../version";

// Values shown by the timing readout. Times are epoch seconds; null means not measured.
export interface DebugValues {
  mode: "live" | "rec";
  engine: "mse" | "still" | "hls";
  now: number;
  label: number;
  floor: number | null;
  ahead: number | null;
  lag: number | null;
  target: number | null;
  rate: number | null;
  wanted: number | null;
  currentTime: number | null;
  mediaTime: number | null;
  startBefore: number | null;
  startAfter: number | null;
  lengthDiff: number | null;
  reseeks: number | null;
}

const num = (v: number | null): string => (v === null ? "-" : v.toFixed(2));

// One "name value" line per value, in a fixed order. No URL or address is ever included.
export function debugLines(v: DebugValues): string[] {
  return [
    `mode ${v.mode}`,
    `engine ${v.engine}`,
    `now ${num(v.now)} ${formatStripTime(v.now)}`,
    `label ${num(v.label)} ${formatStripTime(v.label)}`,
    `floor ${num(v.floor)}`,
    `ahead ${num(v.ahead)}`,
    `lag ${num(v.lag)}`,
    `target ${num(v.target)}`,
    `rate ${num(v.rate)}`,
    `wanted ${num(v.wanted)}`,
    `currentTime ${num(v.currentTime)}`,
    `mediaTime ${num(v.mediaTime)}`,
    `startBefore ${num(v.startBefore)}`,
    `startAfter ${num(v.startAfter)}`,
    `lengthDiff ${num(v.lengthDiff)}`,
    `reseeks ${num(v.reseeks)}`,
    `version ${VERSION}`,
  ];
}
