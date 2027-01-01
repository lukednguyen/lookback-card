import { css, html, LitElement } from "lit";
import { clockText } from "../clip/range";
import type { Mark } from "../events/rules";
import { clampTime, type Piece } from "../recordings/pieces";
import { vi as t } from "../strings";
import { AfterRest } from "./after-rest";
import { sliderRingStyles } from "./focus";
import { keyTarget, timelineKey } from "./slider-keys";
import { SliderText } from "./slider-text";
import {
  bandEdge,
  coastStep,
  releaseVelocity,
  tickStep,
  timeAtX,
  xOf,
} from "./timeline-math";

const SPAN_S = 1800;
// The hardest flick covers 8 hours on any card width: it coasts from the 4 px/ms cap to the 0.02 stop speed.
const COAST_S_PER_PX = (8 * 3600) / ((4 - 0.02) / 0.002002);
// A first step back from live is at least this far, as the live skip button is.
const LIVE_BACK_S = 30;
const CANVAS_H = 40;
const BAR_H = 20;
const TAP_PX = 6;
const GLIDE_MS = 350;
const REDUCED = "(prefers-reduced-motion: reduce)";

interface Drag {
  id: number;
  x: number;
  t: number;
  moved: number;
  samples: [number, number][];
  // The press stopped a coast or a glide: without a move it keeps the time it stopped at.
  stopped: boolean;
}

interface Coast {
  v: number;
  last: number;
  id: number;
}

interface Glide {
  to: number;
  off: number;
  at: number;
  id: number;
}

const z = (n: number): string => String(n).padStart(2, "0");

// Strip of recorded hours with the playhead. While dragged, flicked or glided it draws its own time.
// Emits `scrub-start`, `scrub` (detail: time) while dragged or coasting, `seek` (detail: time) on release, tap or coast end,
// and `scrub-end` when a coast stops without a seek.
export class LbcTimeline extends LitElement {
  static override properties = {
    time: { type: Number },
    min: { attribute: false },
    hours: { attribute: false },
    version: { type: Number },
    idle: { type: Boolean, reflect: true },
    events: { attribute: false },
    selected: { attribute: false },
    live: { attribute: false },
    bandDelay: { type: Number },
  };

  static override styles = [
    css`
      :host {
        display: block;
        height: 40px;
      }
      :host([idle]) {
        opacity: 0;
        pointer-events: none;
      }
      canvas {
        display: block;
        width: 100%;
        height: 40px;
        touch-action: pan-y;
        cursor: pointer;
      }
      canvas:active {
        cursor: grabbing;
      }
      :host([idle]) canvas {
        cursor: none;
      }
    `,
    sliderRingStyles,
  ];

  declare time: number;
  declare min: number | null;
  declare hours: Map<number, Piece[] | null>;
  // Changes whenever the store changes; the strip redraws on it.
  declare version: number;
  declare idle: boolean;
  // Event bars, and the key of the event on screen (highlighted).
  declare events: Mark[];
  declare selected: string | null;
  // True when the card shows live video; a first key step back then skips at least LIVE_BACK_S.
  declare live: boolean;
  // Seconds the recorded band lags the wall clock; see bandEdge.
  declare bandDelay: number;
  // Edge used by the last draw, in seconds; see clockTick.
  private drawnEdge = -Infinity;

  private canvas: HTMLCanvasElement | null = null;
  private resize: ResizeObserver | null = null;
  private drag: Drag | null = null;
  private coast: Coast | null = null;
  private glide: Glide | null = null;
  // The playhead while dragged, flicked or glided.
  private cur = 0;
  // Speed of a coast the user grabbed, carried into the next fling.
  private kick = 0;
  // Key steps are held while keys are pressed, then sent once after a rest.
  private readonly keys = new AfterRest<number>((at) => {
    this.emit("seek", at);
    this.draw();
  });
  private readonly aria = new SliderText();

  get coasting(): boolean {
    return this.coast !== null;
  }

  get interacting(): boolean {
    return (this.drag?.moved ?? 0) >= TAP_PX || this.coast !== null;
  }

  override render() {
    return html`<canvas
      tabindex="0"
      role="slider"
      aria-label=${t.timelineLabel}
      @keydown=${this.onKey}
      @keyup=${this.onKeyUp}
      @focus=${this.onFocus}
      @blur=${this.onBlur}
      @pointerdown=${this.onDown}
      @pointermove=${this.onMove}
      @pointerup=${this.onUp}
      @pointercancel=${this.onCancel}
    ></canvas>`;
  }

  override firstUpdated(): void {
    this.canvas = this.renderRoot.querySelector<HTMLCanvasElement>("canvas");
    if (this.canvas) {
      this.resize = new ResizeObserver(() => this.draw());
      this.resize.observe(this.canvas);
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.canvas) this.resize?.observe(this.canvas);
  }

  override disconnectedCallback(): void {
    this.resize?.disconnect();
    this.endCoast();
    this.stopGlide();
    if (this.drag && this.drag.moved >= TAP_PX) this.emit("scrub-end");
    this.drag = null;
    this.keys.cancel();
    this.aria.stop();
    super.disconnectedCallback();
  }

  override updated(): void {
    this.draw();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || this.drag || !this.time) return;
    const step = timelineKey(e.key, e.shiftKey);
    if (step === null) return;
    e.preventDefault();
    const first = this.keys.value === null;
    const from = this.shown();
    const back =
      first && this.live && typeof step === "number" && step < 0
        ? Math.min(step, -LIVE_BACK_S)
        : step;
    this.stopCoast();
    this.stopGlide();
    this.cur = keyTarget(back, from, this.min, Date.now() / 1000, this.hours);
    this.keys.hold(this.cur);
    if (first) this.emit("scrub-start");
    this.emit("scrub", this.cur);
    this.draw();
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (timelineKey(e.key, e.shiftKey) !== null) this.keys.release();
  }

  private onFocus(): void {
    this.describe(true);
  }

  private onBlur(): void {
    this.keys.flush();
    this.aria.stop();
  }

  // Keeps aria-valuetext on the shown time; while not focused, only when no value was set yet.
  private describe(immediately = false): void {
    const c = this.canvas;
    if (!c || !this.time) return;
    const focused = this.shadowRoot?.activeElement === c;
    if (!focused && c.hasAttribute("aria-valuenow")) return;
    const now = Date.now() / 1000;
    const at = this.shown();
    this.aria.write(
      c,
      {
        min: this.min ?? at,
        max: now,
        now: at,
        text: clockText(at, now),
      },
      immediately,
    );
  }

  // Glides the view to t, as the reference card does for "now". No glide when dragged or hidden.
  glideTo(t: number): void {
    this.keys.flush();
    this.endCoast();
    if (this.drag || document.hidden || matchMedia(REDUCED).matches) return;
    const from = this.shown();
    const jump = this.glide === null && Math.abs(t - from) > 2 * SPAN_S;
    this.stopGlide();
    const start = jump ? t + Math.sign(from - t) * 1.5 * SPAN_S : from;
    this.glide = { to: t, off: start - t, at: Date.now(), id: 0 };
    this.glideFrame();
  }

  private shown(): number {
    return this.glide || this.drag || this.coast || this.keys.value !== null
      ? this.cur
      : this.time;
  }

  private width(): number {
    return this.canvas?.clientWidth || 1;
  }

  private clamp(t: number): number {
    return clampTime(t, this.min, Date.now() / 1000);
  }

  private emit(
    type: "scrub-start" | "scrub" | "scrub-end" | "seek",
    detail?: number,
  ): void {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  private onDown(e: PointerEvent): void {
    if (e.button > 0 || this.drag || !this.time) return;
    this.keys.flush();
    this.kick = this.coast?.v ?? 0;
    const stopped = this.coast !== null || this.glide !== null;
    this.cur = this.shown();
    this.stopCoast();
    this.stopGlide();
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      t: this.cur,
      moved: 0,
      samples: [],
      stopped,
    };
  }

  private onMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const now = Date.now();
    const last = d.samples.at(-1);
    if (!last || last[1] !== e.clientX) d.samples.push([now, e.clientX]);
    while (d.samples.length > 2 && (d.samples[0]?.[0] ?? now) < now - 100)
      d.samples.shift();
    const dx = e.clientX - d.x;
    const was = d.moved;
    d.moved = Math.max(was, Math.abs(dx));
    if (d.moved < TAP_PX) return;
    if (was < TAP_PX) {
      this.canvas?.setPointerCapture(e.pointerId);
      this.emit("scrub-start");
    }
    this.cur = this.clamp(d.t - (dx * SPAN_S) / this.width());
    this.emit("scrub", this.cur);
    this.draw();
  }

  private onUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (d.moved < TAP_PX) {
      if (d.stopped) {
        this.cur = d.t;
      } else {
        // A tap centres the playhead on the tapped point.
        const rect = this.canvas?.getBoundingClientRect();
        if (!rect) return;
        this.cur = this.clamp(
          timeAtX(e.clientX - rect.left, d.t, rect.width, SPAN_S),
        );
      }
      this.draw();
      this.emit("seek", this.cur);
      return;
    }
    const grabbed = this.kick;
    this.kick = 0;
    let v = matchMedia(REDUCED).matches
      ? 0
      : releaseVelocity(d.samples, Date.now());
    if (v && grabbed && Math.sign(v) === Math.sign(grabbed))
      v = Math.max(-4, Math.min(4, v + grabbed));
    if (v) {
      this.startCoast(v);
      return;
    }
    this.emit("seek", this.cur);
  }

  // A cancelled drag goes back to where it started and ends the scrub.
  private onCancel(e: PointerEvent): void {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    this.cur = d.t;
    this.draw();
    if (d.moved >= TAP_PX || d.stopped) this.emit("seek", d.t);
  }

  private startCoast(v: number): void {
    const c: Coast = { v, last: Date.now(), id: 0 };
    this.coast = c;
    c.id = requestAnimationFrame(() => this.coastFrame());
  }

  private coastFrame(): void {
    const c = this.coast;
    if (!c) return;
    const now = Date.now();
    const { move, v } = coastStep(c.v, now - c.last);
    c.last = now;
    c.v = v;
    if (document.hidden || !this.isConnected) {
      this.endCoast();
      return;
    }
    const raw = this.cur - move * COAST_S_PER_PX;
    this.cur = this.clamp(raw);
    if (this.cur !== raw || Math.abs(v) < 0.02) {
      this.stopCoast();
      this.emit("seek", this.cur);
      return;
    }
    this.emit("scrub", this.cur);
    this.draw();
    c.id = requestAnimationFrame(() => this.coastFrame());
  }

  private stopCoast(): void {
    if (this.coast) cancelAnimationFrame(this.coast.id);
    this.coast = null;
  }

  // A coast that stops without a seek: the scrub ends with it.
  private endCoast(): void {
    if (this.coast === null) return;
    this.stopCoast();
    this.emit("scrub-end");
  }

  private glideFrame(): void {
    const g = this.glide;
    if (!g) return;
    const p = Math.min(1, (Date.now() - g.at) / GLIDE_MS);
    const e = 1 - (1 - p) ** 3;
    this.cur = g.to + g.off * (1 - e);
    this.draw();
    if (p >= 1) this.glide = null;
    else g.id = requestAnimationFrame(() => this.glideFrame());
  }

  private stopGlide(): void {
    if (this.glide) cancelAnimationFrame(this.glide.id);
    this.glide = null;
  }

  // Called on each card clock tick: the strip redraws only when the band's edge moved by a canvas pixel.
  clockTick(): void {
    const px =
      (Math.abs(this.edgeNow() - this.drawnEdge) * this.width()) / SPAN_S;
    if (px >= 1) this.draw();
  }

  private edgeNow(): number {
    return bandEdge({
      now: Date.now() / 1000,
      delay: this.bandDelay ?? 0,
      live: !!this.live,
      shown: this.shown(),
      scrubbing: !!(this.drag || this.coast || this.glide),
    });
  }

  private draw(): void {
    this.describe();
    const canvas = this.canvas;
    const ctx = canvas?.getContext("2d");
    const hours = this.hours;
    if (!canvas || !ctx || !hours) return;
    const w = this.width();
    const ratio = window.devicePixelRatio || 1;
    const W = Math.round(w * ratio);
    const H = Math.round(CANVAS_H * ratio);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const T = this.shown();
    const L = T - SPAN_S / 2;
    const X = (t: number): number => xOf(t, T, w, SPAN_S);
    const edge = this.edgeNow();
    this.drawnEdge = edge;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, CANVAS_H);
    ctx.setTransform(ratio, 0, 0, ratio, 0, BAR_H * ratio);
    ctx.fillStyle = "rgba(0,0,0,.6)";
    ctx.fillRect(0, 0, w, BAR_H);
    for (const [start, pieces] of hours) {
      if (start + 3600 < L || start > L + SPAN_S) continue;
      let runs = pieces;
      if (runs) ctx.fillStyle = "rgba(2,150,180,.65)";
      else {
        ctx.fillStyle = "rgba(2,136,168,.35)";
        runs = [[start, start + 3600]];
      }
      for (const [a, b] of runs) {
        const x = X(a);
        const y = X(Math.min(b, edge));
        if (y > 0 && x < w && y > x) ctx.fillRect(x, 0, y - x, BAR_H);
      }
    }
    // A bar is at least 3 px wide, 4 px when flagged.
    const end = (m: Mark): number =>
      Math.max(m.end ?? edge, m.start + ((m.flagged ? 4 : 3) * SPAN_S) / w);
    const marks = this.events ?? [];
    for (const [color, flagged] of [
      ["#ff9800", false],
      ["#e040fb", true],
    ] as const) {
      ctx.fillStyle = color;
      for (const m of marks) {
        if (m.flagged !== flagged) continue;
        const x = X(m.start);
        const y = X(end(m));
        if (y > 0 && x < w) ctx.fillRect(x, 0, y - x, BAR_H);
      }
    }
    const on = marks.find((m) => m.key === this.selected);
    if (on) {
      const x0 = X(on.start);
      const x1 = X(end(on));
      ctx.fillStyle = "rgba(255,255,255,.4)";
      ctx.fillRect(x0, 0, x1 - x0, BAR_H);
      ctx.fillStyle = "#fff";
      ctx.fillRect(x0, 0, x1 - x0, 1);
      ctx.fillRect(x0, BAR_H - 1, x1 - x0, 1);
    }
    const step = tickStep(w, SPAN_S);
    const every = step / 5;
    const offset = new Date().getTimezoneOffset() * 60;
    ctx.fillStyle = "#fff";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    for (
      let t = Math.ceil((L - offset) / every) * every + offset;
      t < L + SPAN_S;
      t += every
    ) {
      const x = X(t);
      const big =
        Math.abs((t - offset) / step - Math.round((t - offset) / step)) < 0.001;
      ctx.fillRect(x, 0, 1, big ? 4 : 3);
      if (big) {
        const q = new Date(t * 1000);
        ctx.fillText(`${z(q.getHours())}:${z(q.getMinutes())}`, x, 15);
      }
    }
    ctx.fillStyle = "#ff5252";
    ctx.fillRect(w / 2 - 1, 0, 2, BAR_H);
  }
}

if (!customElements.get("lbc-timeline")) {
  customElements.define("lbc-timeline", LbcTimeline);
}
