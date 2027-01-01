// Picture zoom maths. A view is a scale and a pan, both in percent of the picture; pan is 0 or negative.
export interface Zoom {
  s: number;
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

// Start of a pinch: finger distance, scale and midpoint in picture coordinates at that moment.
export interface Pinch {
  d: number;
  s: number;
  x: number;
  y: number;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
// A pinch that lifts below this scale snaps back to 1x.
export const SNAP_SCALE = 1.08;
export const TAP_MOVE_PX = 6;
const DOUBLE_TAP_MS = 260;
const DOUBLE_TAP_PX = 40;

export const RESET: Zoom = { s: 1, x: 0, y: 0 };

export function clampScale(s: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

// The picture always covers the frame: pan stays between -(s - 1) * 100 and 0 percent.
export function clampPan(v: number, s: number): number {
  return Math.min(0, Math.max(-(s - 1) * 100, v)) || 0;
}

export function clampZoom(z: Zoom): Zoom {
  const s = clampScale(z.s);
  return { s, x: clampPan(z.x, s), y: clampPan(z.y, s) };
}

// Scales about the point (px, py), so that point stays under the finger.
export function zoomAt(view: Zoom, s: number, px: number, py: number): Zoom {
  const cx = (px - view.x) / view.s;
  const cy = (py - view.y) / view.s;
  const next = clampScale(s);
  return clampZoom({ s: next, x: px - cx * next, y: py - cy * next });
}

export function panBy(view: Zoom, dx: number, dy: number): Zoom {
  return clampZoom({ s: view.s, x: view.x + dx, y: view.y + dy });
}

export function startPinch(
  view: Zoom,
  d: number,
  mx: number,
  my: number,
): Pinch {
  return {
    d,
    s: view.s,
    x: (mx - view.x) / view.s,
    y: (my - view.y) / view.s,
  };
}

export function pinchTo(p: Pinch, d: number, mx: number, my: number): Zoom {
  const s = clampScale((p.s * d) / p.d);
  return clampZoom({ s, x: mx - p.x * s, y: my - p.y * s });
}

// Double tap: 1x goes to 2.5x at the tap point, anything zoomed goes back to 1x.
export function doubleTapTo(view: Zoom, px: number, py: number): Zoom {
  return view.s > 1 ? RESET : zoomAt(view, DOUBLE_TAP_SCALE, px, py);
}

// Two taps close in time and place. `prev` is the earlier tap, if any.
export function isDoubleTap(
  prev: { x: number; y: number; at: number } | null,
  x: number,
  y: number,
  now: number,
): boolean {
  if (!prev || now - prev.at >= DOUBLE_TAP_MS) return false;
  return Math.hypot(x - prev.x, y - prev.y) < DOUBLE_TAP_PX;
}

// Client point as percent of the picture rectangle.
export function pointPercent(
  clientX: number,
  clientY: number,
  r: Rect,
): [number, number] {
  return [
    ((clientX - r.left) / (r.width || 1)) * 100,
    ((clientY - r.top) / (r.height || 1)) * 100,
  ];
}

// Minimap click: centres the visible part on the point.
export function centreAt(
  view: Zoom,
  clientX: number,
  clientY: number,
  r: Rect,
): Zoom {
  return clampZoom({
    s: view.s,
    x: 50 - ((clientX - r.left) / (r.width || 1)) * view.s * 100,
    y: 50 - ((clientY - r.top) / (r.height || 1)) * view.s * 100,
  });
}

// The visible part as a box on the minimap, in percent of the minimap.
export function indicator(view: Zoom): {
  w: number;
  h: number;
  l: number;
  t: number;
} {
  return {
    w: 100 / view.s,
    h: 100 / view.s,
    l: -view.x / view.s || 0,
    t: -view.y / view.s || 0,
  };
}

export function scaleLabel(s: number): string {
  return `${Math.round(s * 10) / 10}x`;
}
