import { css, html, LitElement, type PropertyValues } from "lit";
import type { FilmCell } from "../clip/film";
import {
  clockText,
  dragEnd,
  dragStart,
  followWindow,
  MIN_CLIP_S,
  outsideWindow,
  realGaps,
  stripWindow,
  windowMoved,
} from "../clip/range";
import type { Mark } from "../events/rules";
import type { Piece } from "../recordings/pieces";
import { vi as t } from "../strings";
import { AfterRest } from "./after-rest";
import { sliderRingStyles } from "./focus";
import { clipKey } from "./slider-keys";
import { SliderText } from "./slider-text";

const STRIP_H = 56;
const CANVAS_H = 84;
const KNOB_Y = STRIP_H + 14;
const TILE_W = 12;

type Drag = {
  k: "a" | "b" | "p" | "pan";
  x0: number;
  w00: number;
  w10: number;
  last: number;
  moved: boolean;
};

// Window of 180 to 450 s with the range in it. Start and end handles, playhead, recorded
// parts (gaps hatched). Emits `range-change` (detail: [a, b]) and `playhead` (detail: seconds).
export class LbcClipStrip extends LitElement {
  static override properties = {
    a: { type: Number },
    b: { type: Number },
    ph: { type: Number },
    lo: { type: Number },
    hi: { type: Number },
    segs: { attribute: false },
    cells: { attribute: false },
    loaded: { attribute: false },
    marks: { attribute: false },
  };

  static override styles = [
    css`
      :host {
        display: block;
      }
      canvas {
        display: block;
        width: 100%;
        height: ${CANVAS_H}px;
        touch-action: none;
      }
      .wrap {
        position: relative;
      }
      .part {
        position: absolute;
        pointer-events: none;
        top: 0;
        width: ${TILE_W}px;
        height: ${STRIP_H}px;
      }
      .part.p {
        top: ${KNOB_Y - 8}px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
      }
      .part[role="slider"]:focus-visible {
        outline-offset: 2px;
      }
      .part.a[role="slider"]:focus-visible,
      .part.b[role="slider"]:focus-visible {
        outline-color: #fff;
      }
    `,
    sliderRingStyles,
  ];

  declare a: number;
  declare b: number;
  declare ph: number;
  declare lo: number;
  declare hi: number;
  declare segs: Piece[];
  declare cells: FilmCell[];
  // Span of the last read, wall time; only inside it is a gap known.
  declare loaded: [number, number] | null;
  declare marks: Mark[];
  private w0 = 0;
  private w1 = 0;
  private drag: Drag | null = null;
  private edge: ReturnType<typeof setInterval> | null = null;
  // Window changes from the keys are sent once after a rest.
  private readonly moved = new AfterRest<[number, number]>((win) =>
    this.dispatchEvent(new CustomEvent("window-change", { detail: win })),
  );
  private readonly aria = new SliderText();

  constructor() {
    super();
    this.segs = [];
    this.cells = [];
    this.loaded = null;
    this.marks = [];
    this.a = 0;
    this.b = 0;
    this.ph = 0;
    this.lo = 0;
    this.hi = 0;
  }

  override render() {
    return html`<div class="wrap">
      <canvas
        role="img"
        aria-label=${t.clipStripLabel}
        @pointerdown=${this.onDown}
        @pointermove=${this.onMove}
        @pointerup=${this.onUp}
        @pointercancel=${this.onUp}
      ></canvas>
      ${(["a", "b", "p"] as const).map(
        (k) => html`<div
          class="part ${k}"
          role="slider"
          tabindex="0"
          aria-label=${k === "a" ? t.clipStart : k === "b" ? t.clipEnd : t.clipPlayhead}
          @keydown=${(e: KeyboardEvent) => this.onKey(k, e)}
          @keyup=${() => this.moved.release()}
          @focus=${() => this.describe(k, true)}
          @blur=${() => {
            this.moved.flush();
            this.aria.stop();
          }}
        ></div>`,
      )}
    </div>`;
  }

  override firstUpdated(): void {
    this.recentre();
  }

  override updated(changed: PropertyValues): void {
    if (this.drag) return;
    if (
      (changed.has("a") || changed.has("b")) &&
      outsideWindow([this.w0, this.w1], this.a, this.b)
    )
      this.recentre();
    this.draw();
  }

  override disconnectedCallback(): void {
    this.stopEdge();
    this.moved.cancel();
    this.aria.stop();
    super.disconnectedCallback();
  }

  // The window shows the range with some room around it.
  recentre(): void {
    [this.w0, this.w1] = stripWindow(this.a, this.b);
    this.draw();
    this.dispatchEvent(
      new CustomEvent("window-change", { detail: [this.w0, this.w1] }),
    );
  }

  private get canvas(): HTMLCanvasElement | null {
    return this.renderRoot.querySelector("canvas");
  }

  private width(): number {
    return this.canvas?.clientWidth || this.clientWidth || 1;
  }

  private x(time: number, w: number): number {
    return ((time - this.w0) / (this.w1 - this.w0)) * w;
  }

  // Which part of the strip a press at (x, y) hits.
  private hit(x: number, y: number): Drag["k"] {
    const w = this.width();
    const xa = this.x(this.a, w);
    const xb = this.x(this.b, w);
    const xp = this.x(this.ph, w);
    if (y >= STRIP_H || (y >= 40 && Math.abs(x - xp) <= 14)) return "p";
    const inw = Math.min(14, (xb - xa) / 4);
    const ina = x >= xa - 28 && x <= xa + inw;
    const inb = x >= xb - inw && x <= xb + 28;
    if (ina && inb) return Math.abs(x - xa) <= Math.abs(x - xb) ? "a" : "b";
    if (ina) return "a";
    if (inb) return "b";
    if (x > xa && x < xb) return "p";
    return "pan";
  }

  private onDown(e: PointerEvent): void {
    if (e.button > 0) return;
    this.moved.flush();
    const q = this.canvas?.getBoundingClientRect();
    if (!q || !this.canvas) return;
    const x = e.clientX - q.left;
    const k = this.hit(x, e.clientY - q.top);
    this.drag = {
      k,
      x0: x,
      w00: this.w0,
      w10: this.w1,
      last: x,
      moved: false,
    };
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a convenience; the drag works without it.
    }
    this.draw();
  }

  private onMove(e: PointerEvent): void {
    const q = this.canvas?.getBoundingClientRect();
    if (!q) return;
    const x = e.clientX - q.left;
    if (!this.drag) {
      const k = this.hit(x, e.clientY - q.top);
      if (this.canvas)
        this.canvas.style.cursor =
          k === "p" ? "grab" : k === "a" || k === "b" ? "ew-resize" : "pointer";
      return;
    }
    this.apply(x);
    const w = this.width();
    if (this.drag.k === "a" || this.drag.k === "b")
      this.setEdge(x < 24 ? -1 : x > w - 24 ? 1 : 0);
  }

  // A window moved by a drag, or a range left outside it, is loaded again.
  private onUp(): void {
    const d = this.drag;
    this.drag = null;
    this.setEdge(0);
    if (outsideWindow([this.w0, this.w1], this.a, this.b)) this.recentre();
    else if (d && windowMoved([d.w00, d.w10], [this.w0, this.w1]))
      this.dispatchEvent(
        new CustomEvent("window-change", { detail: [this.w0, this.w1] }),
      );
    this.draw();
  }

  // Moves the grabbed part to pointer x. Handles keep 5 to 300 s; the playhead stays in the range.
  private apply(x: number): void {
    const d = this.drag;
    if (!d) return;
    const w = this.width();
    const span = this.w1 - this.w0;
    const tf = this.w0 + (x / w) * span;
    d.last = x;
    if (Math.abs(x - d.x0) > 3) d.moved = true;
    if (d.k !== "pan") {
      this.moveTo(d.k, tf);
    } else if (d.moved) {
      this.w0 = d.w00 - ((x - d.x0) / w) * span;
      this.w1 = this.w0 + span;
    }
    this.draw();
  }

  // Moves a handle or the playhead to time tf, within its limits.
  private moveTo(k: "a" | "b" | "p", tf: number): void {
    if (k === "a") this.setRange(dragStart(tf, this.b, this.lo), this.b);
    else if (k === "b") this.setRange(this.a, dragEnd(tf, this.a, this.hi));
    else this.setPlayhead(Math.max(this.a, Math.min(tf, this.b)));
  }

  private valueAt(k: "a" | "b" | "p"): number {
    return k === "a" ? this.a : k === "b" ? this.b : this.ph;
  }

  private onKey(k: "a" | "b" | "p", e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || this.drag) return;
    const by = clipKey(e.key, e.shiftKey);
    if (by === null) return;
    e.preventDefault();
    this.moveTo(k, this.valueAt(k) + by);
    const next = followWindow([this.w0, this.w1], this.valueAt(k));
    if (windowMoved([this.w0, this.w1], next)) {
      [this.w0, this.w1] = next;
      this.moved.hold(next);
    }
    this.draw();
    this.describe(k, true);
  }

  private describe(k: "a" | "b" | "p", immediately = false): void {
    const el = this.renderRoot.querySelector(`.part.${k}`);
    if (!el) return;
    const [min, max] =
      k === "a"
        ? [dragStart(-Infinity, this.b, this.lo), this.b - MIN_CLIP_S]
        : k === "b"
          ? [this.a + MIN_CLIP_S, dragEnd(Infinity, this.a, this.hi)]
          : [this.a, this.b];
    const at = this.valueAt(k);
    this.aria.write(
      el,
      { min, max, now: at, text: clockText(at, Date.now() / 1000) },
      immediately,
    );
  }

  // Puts the transparent handle boxes over the drawn handles and playhead.
  private place(w: number): void {
    const parts = {
      a: Math.min(Math.max(0, this.x(this.a, w) - 12), w - 12),
      b: Math.min(Math.max(0, this.x(this.b, w)), w - 12),
      p: Math.min(Math.max(0, this.x(this.ph, w)), w) - 8,
    };
    for (const k of ["a", "b", "p"] as const) {
      const el = this.renderRoot.querySelector<HTMLElement>(`.part.${k}`);
      if (!el) continue;
      el.style.left = `${parts[k]}px`;
      if (
        this.shadowRoot?.activeElement === el ||
        !el.hasAttribute("aria-valuenow")
      )
        this.describe(k);
    }
  }

  private setRange(a: number, b: number): void {
    if (a === this.a && b === this.b) return;
    this.a = a;
    this.b = b;
    this.ph = Math.max(this.a, Math.min(this.ph, this.b));
    this.dispatchEvent(new CustomEvent("range-change", { detail: [a, b] }));
  }

  private setPlayhead(at: number): void {
    if (at === this.ph) return;
    this.ph = at;
    this.dispatchEvent(new CustomEvent("playhead", { detail: at }));
  }

  // Pans the window while a handle is held at the edge, as the old card did (80 ms steps).
  private setEdge(dir: -1 | 0 | 1): void {
    if (!dir) {
      this.stopEdge();
      return;
    }
    if (this.edge !== null) return;
    this.edge = setInterval(() => {
      if (!this.drag) return;
      const span = this.w1 - this.w0;
      this.w0 += dir * span * 0.03;
      this.w1 = this.w0 + span;
      this.apply(this.drag.last);
    }, 80);
  }

  private stopEdge(): void {
    if (this.edge !== null) clearInterval(this.edge);
    this.edge = null;
  }

  private draw(): void {
    const c = this.canvas;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const w = this.width();
    const r = devicePixelRatio || 1;
    c.width = Math.round(w * r);
    c.height = Math.round(CANVAS_H * r);
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, CANVAS_H);
    const h = STRIP_H;
    const X = (v: number): number => this.x(v, w);
    const cl = (v: number): number => Math.min(w, Math.max(0, v));
    g.fillStyle = "#202020";
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.7;
    for (const c of this.cells) {
      const x0 = X(c.t0);
      const x1 = X(c.t1);
      if (x1 < 0 || x0 > w) continue;
      g.drawImage(c.canvas, x0, 0, Math.max(1, x1 - x0), h);
    }
    g.globalAlpha = 1;
    g.fillStyle = "rgba(255,255,255,.12)";
    g.fillRect(0, h - 6, w, 6);
    g.fillStyle = "rgba(2,136,168,.95)";
    for (const [s, e] of this.segs) {
      const x0 = cl(X(Math.max(s, this.w0)));
      const x1 = cl(X(Math.min(e, this.w1)));
      if (x1 > x0) g.fillRect(x0, h - 6, x1 - x0, 6);
    }
    const xa = X(this.a);
    const xb = X(this.b);
    g.fillStyle = "rgba(0,0,0,.55)";
    g.fillRect(0, 0, cl(xa), h);
    g.fillRect(cl(xb), 0, w - cl(xb), h);
    this.hatchGaps(g, h);
    g.fillStyle = "rgba(255,152,0,.4)";
    const now = Date.now() / 1000;
    for (const m of this.marks) {
      const f = m.end ?? now;
      if (f < this.w0 || m.start > this.w1) continue;
      const x0 = cl(X(Math.max(m.start, this.w0)));
      const x1 = cl(X(Math.min(f, this.w1)));
      g.fillRect(x0, 0, Math.max(2, x1 - x0), 5);
    }
    g.fillStyle = "#0288a8";
    g.fillRect(cl(xa), 0, Math.max(3, cl(xb) - cl(xa)), 3);
    g.fillRect(cl(xa), h - 3, Math.max(3, cl(xb) - cl(xa)), 3);
    const hs = Math.min(Math.max(0, xa - 12), w - 12);
    const he = Math.min(Math.max(0, xb), w - 12);
    g.fillStyle = "#0288a8";
    g.beginPath();
    g.roundRect(hs, 0, TILE_W, h, [4, 0, 0, 4]);
    g.fill();
    g.beginPath();
    g.roundRect(he, 0, TILE_W, h, [0, 4, 4, 0]);
    g.fill();
    g.fillStyle = "#fff";
    g.fillRect(hs + 5, 14, 2, h - 28);
    g.fillRect(he + 5, 14, 2, h - 28);
    const px = X(this.ph);
    if (px >= 0 && px <= w) {
      g.save();
      g.shadowColor = "rgba(0,0,0,.35)";
      g.shadowBlur = 1;
      g.fillStyle = "#fff";
      g.fillRect(px - 1, 0, 2, KNOB_Y);
      g.beginPath();
      g.arc(px, KNOB_Y, this.drag?.k === "p" ? 8 : 6, 0, 2 * Math.PI);
      g.fill();
      g.restore();
    }
    if (this.drag && this.drag.k !== "pan") {
      const at =
        this.drag.k === "a" ? this.a : this.drag.k === "b" ? this.b : this.ph;
      const bx = this.drag.k === "a" ? xa : this.drag.k === "b" ? xb : px;
      const label = clockText(at, Date.now() / 1000);
      g.font = "11px sans-serif";
      const bw = g.measureText(label).width;
      g.save();
      g.shadowColor = "rgba(0,0,0,.6)";
      g.shadowBlur = 2;
      g.fillStyle = "#fff";
      g.fillText(label, Math.max(2, Math.min(w - bw - 2, bx - bw / 2)), 12);
      g.restore();
    }
    this.place(w);
  }

  // Grey section for a real gap (2 s or more) inside the loaded span only.
  private hatchGaps(g: CanvasRenderingContext2D, h: number): void {
    if (!this.loaded) return;
    const h0 = Math.max(this.w0, this.loaded[0]);
    const h1 = Math.min(this.w1, this.loaded[1]);
    if (h1 <= h0) return;
    const X = (v: number): number => this.x(v, this.width());
    for (const [s, e] of realGaps(this.segs, h0, h1))
      this.hatch(g, X(s), X(e), h);
  }

  // A crossed-out grey section with its label when it is wide enough.
  private hatch(
    g: CanvasRenderingContext2D,
    x0: number,
    x1: number,
    h: number,
  ): void {
    const a = Math.max(0, x0);
    const b = Math.min(this.width(), x1);
    if (b <= a) return;
    g.save();
    g.beginPath();
    g.rect(a, 0, b - a, h);
    g.clip();
    g.fillStyle = "rgba(90,90,90,.85)";
    g.fillRect(a, 0, b - a, h);
    g.strokeStyle = "rgba(220,220,220,.35)";
    g.lineWidth = 1;
    for (let x = a - h; x < b; x += 8) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + h, 0);
      g.stroke();
    }
    if (b - a >= 90) {
      g.fillStyle = "#eee";
      g.font = "12px sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(t.clipNoRecording, (a + b) / 2, h / 2);
    }
    g.restore();
  }
}

if (!customElements.get("lbc-clip-strip")) {
  customElements.define("lbc-clip-strip", LbcClipStrip);
}
