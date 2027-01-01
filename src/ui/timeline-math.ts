// Pure maths of the timeline strip. `span` is the seconds shown across `width` pixels.
const STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600];

// Smallest step that leaves at least 110 px between labels.
export function tickStep(width: number, span: number): number {
  return STEPS.find((q) => (q * width) / span >= 110) ?? 21600;
}

export function xOf(
  t: number,
  centre: number,
  width: number,
  span: number,
): number {
  return ((t - (centre - span / 2)) * width) / span;
}

export function timeAtX(
  x: number,
  centre: number,
  width: number,
  span: number,
): number {
  return centre + ((x - width / 2) * span) / width;
}

// Fling speed in px/ms from [time ms, x px] samples; 0 when the release is too slow or too old.
export function releaseVelocity(
  samples: [number, number][],
  now: number,
): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (!last || now - last[0] > 60) return 0;
  let first = samples[0];
  for (const x of samples)
    if (last[0] - x[0] <= 100) {
      first = x;
      break;
    }
  if (!first) return 0;
  const dt = last[0] - first[0];
  if (dt < 8) return 0;
  const v = (last[1] - first[1]) / dt;
  if (Math.abs(v) <= 0.15) return 0;
  return Math.max(-4, Math.min(4, v));
}

// One frame of coasting: `move` is the px-equivalent distance to travel, `v` the speed left.
export function coastStep(v: number, dt: number): { move: number; v: number } {
  const r = 0.998 ** dt;
  return { move: (v * (1 - r)) / 0.002002, v: v * r };
}

// Live time this close to the live edge is drawn as the edge, so the recorded band meets the playhead.
const LIVE_MEET_S = 10;

// Right end of the recorded band in seconds. While dragged, flicked or glided it is the wall clock less the delay, so
// all blue stays visible; in live it is the shown time when that is near the wall clock less the delay; else the wall clock less the delay.
export function bandEdge(v: {
  now: number;
  delay: number;
  live: boolean;
  shown: number;
  scrubbing: boolean;
}): number {
  const edge = v.now - v.delay;
  if (v.scrubbing) return edge;
  return v.live && Math.abs(v.shown - edge) < LIVE_MEET_S ? v.shown : edge;
}

// "dd/mm  hh:mm:ss" in local time, as the reference card's strip label.
export function formatStripTime(t: number): string {
  const d = new Date(t * 1000);
  const z = (n: number): string => String(n).padStart(2, "0");
  return `${z(d.getDate())}/${z(d.getMonth() + 1)}  ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}
