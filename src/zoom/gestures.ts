import {
  clampZoom,
  doubleTapTo,
  isDoubleTap,
  type Pinch,
  panBy,
  pinchTo,
  pointPercent,
  RESET,
  type Rect,
  SNAP_SCALE,
  startPinch,
  TAP_MOVE_PX,
  type Zoom,
  zoomAt,
} from "./math";

export interface ZoomHost {
  // The picture: its pointer, wheel and gesture events drive the zoom.
  surface(): HTMLElement | null;
  // The wrapper around the video slots, the recording video and the still: gets the transform.
  layer(): HTMLElement | null;
  changed(view: Zoom): void;
}

// Controls on the picture keep their own taps: these never start a zoom gesture.
const CONTROLS = "lbc-video-controls, .alert, lbc-minimap, lbc-timeline";
// A click that ends a pan or pinch is not a tap.
const SWALLOW_MS = 350;
const ZERO = { x: 0, y: 0 };

// iOS pinch arrives as gesture events; scale and point are read from them.
type GestureLike = Event & { scale: number; clientX: number; clientY: number };

// Zoom and pan of the picture. The view is kept across live and recordings until reset.
export class ZoomGestures {
  private view: Zoom = RESET;
  private surface: HTMLElement | null = null;
  private readonly pts = new Map<number, { x: number; y: number }>();
  private pinch: Pinch | null = null;
  private drag: {
    id: number;
    x0: number;
    y0: number;
    x: number;
    y: number;
    moved: number;
  } | null = null;
  private lastTap: { x: number; y: number; at: number } | null = null;
  private swallowUntil = 0;
  private gestureScale = 1;
  private readonly host: ZoomHost;

  constructor(host: ZoomHost) {
    this.host = host;
  }

  // Adds the listeners once the picture is rendered. The card keeps them for its whole life.
  connect(): void {
    const s = this.host.surface();
    if (!s) return;
    this.surface = s;
    s.addEventListener("pointerdown", this.onDown);
    s.addEventListener("pointermove", this.onMove);
    s.addEventListener("pointerup", this.onUp);
    s.addEventListener("pointercancel", this.onCancel);
    s.addEventListener("wheel", this.onWheel, { passive: false });
    s.addEventListener("click", this.onClick, true);
    s.addEventListener("dragstart", this.onDragStart);
    s.addEventListener("gesturestart", this.onGestureStart, { passive: false });
    s.addEventListener("gesturechange", this.onGestureChange, {
      passive: false,
    });
    this.paint();
  }

  reset(): void {
    this.set(RESET);
  }

  set(v: Zoom): void {
    this.view = clampZoom(v);
    this.paint();
    this.host.changed(this.view);
  }

  private paint(): void {
    const { s, x, y } = this.view;
    const layer = this.host.layer();
    if (layer)
      layer.style.transform =
        s > 1 ? `translate(${x}%, ${y}%) scale(${s})` : "";
    // Zoomed, the picture takes the touch; at 1x a vertical swipe still scrolls the page.
    this.surface?.classList.toggle("zoomed", s > 1);
  }

  private box(): Rect {
    const r = this.surface?.getBoundingClientRect();
    return r ?? { left: 0, top: 0, width: 1, height: 1 };
  }

  private skip(e: Event): boolean {
    const t = e.target;
    return t instanceof Element && t.closest(CONTROLS) !== null;
  }

  // Finger distance and midpoint of the two pointers, the midpoint in percent.
  private two(): [number, number, number] {
    const [a = ZERO, b = ZERO] = this.pts.values();
    const [mx, my] = pointPercent((a.x + b.x) / 2, (a.y + b.y) / 2, this.box());
    return [Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), mx, my];
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (e.button > 0 || this.skip(e)) return;
    this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.surface?.setPointerCapture(e.pointerId);
    } catch {
      // Not capturable: the moves simply stop at the edge.
    }
    if (this.pts.size === 2) {
      const [d, mx, my] = this.two();
      this.pinch = startPinch(this.view, d, mx, my);
      this.drag = null;
    } else if (this.pts.size === 1) {
      this.drag = {
        id: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        moved: 0,
      };
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch && this.pts.size === 2) {
      const [d, mx, my] = this.two();
      this.set(pinchTo(this.pinch, d, mx, my));
      return;
    }
    const dr = this.drag;
    if (!dr || dr.id !== e.pointerId) return;
    const dx = e.clientX - dr.x;
    const dy = e.clientY - dr.y;
    dr.x = e.clientX;
    dr.y = e.clientY;
    dr.moved = Math.max(
      dr.moved,
      Math.hypot(e.clientX - dr.x0, e.clientY - dr.y0),
    );
    if (dr.moved < TAP_MOVE_PX || this.view.s <= 1) return;
    const b = this.box();
    this.set(
      panBy(
        this.view,
        (dx / (b.width || 1)) * 100,
        (dy / (b.height || 1)) * 100,
      ),
    );
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (!this.pts.delete(e.pointerId)) return;
    if (this.pinch) {
      // A pinch never counts as a tap. A finger left on the picture pans on.
      this.pinch = null;
      this.swallowUntil = Date.now() + SWALLOW_MS;
      if (this.view.s < SNAP_SCALE) this.set(RESET);
      const [left] = this.pts.entries();
      this.drag = left
        ? {
            id: left[0],
            x0: left[1].x,
            y0: left[1].y,
            x: left[1].x,
            y: left[1].y,
            moved: TAP_MOVE_PX,
          }
        : null;
      return;
    }
    const dr = this.drag;
    if (!dr || dr.id !== e.pointerId) return;
    this.drag = null;
    if (dr.moved >= TAP_MOVE_PX) {
      this.swallowUntil = Date.now() + SWALLOW_MS;
      this.lastTap = null;
      return;
    }
    const now = Date.now();
    if (isDoubleTap(this.lastTap, e.clientX, e.clientY, now)) {
      this.lastTap = null;
      const [px, py] = pointPercent(e.clientX, e.clientY, this.box());
      this.set(doubleTapTo(this.view, px, py));
      return;
    }
    this.lastTap = { x: e.clientX, y: e.clientY, at: now };
  };

  private readonly onCancel = (e: PointerEvent): void => {
    if (!this.pts.delete(e.pointerId)) return;
    if (this.pts.size < 2) this.pinch = null;
    if (this.drag?.id === e.pointerId) this.drag = null;
  };

  // Ctrl + wheel, and a trackpad pinch (which browsers send as ctrl + wheel). A plain wheel scrolls the page.
  private readonly onWheel = (e: WheelEvent): void => {
    // Also over controls: the browser must not zoom the page instead.
    if (!e.ctrlKey) return;
    e.preventDefault();
    const [px, py] = pointPercent(e.clientX, e.clientY, this.box());
    this.set(
      zoomAt(this.view, this.view.s * Math.exp(-e.deltaY / 100), px, py),
    );
  };

  private readonly onGestureStart = (e: Event): void => {
    e.preventDefault();
    if (this.pts.size) return;
    this.gestureScale = this.view.s;
  };

  private readonly onGestureChange = (e: Event): void => {
    e.preventDefault();
    const g = e as GestureLike;
    if (this.pts.size) return;
    const [px, py] = pointPercent(g.clientX, g.clientY, this.box());
    this.set(zoomAt(this.view, this.gestureScale * g.scale, px, py));
  };

  // A pan or pinch that ended on the picture must not also press a control or count as a tap.
  private readonly onClick = (e: Event): void => {
    if (this.skip(e)) return;
    if (Date.now() < this.swallowUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  private readonly onDragStart = (e: Event): void => e.preventDefault();
}
