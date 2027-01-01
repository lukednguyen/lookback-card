import { css, html, LitElement } from "lit";
import {
  centreAt,
  indicator,
  RESET,
  scaleLabel,
  type Zoom,
} from "../zoom/math";

// Shown this long after the last zoom change or release, as the reference player.
const HOLD_MS = 1500;
const DRAW_MS = 250;

// Map of the whole frame with the visible part boxed. Shown only while zoomed.
// Emits `pan` with the view centred on the press; the card applies it.
export class LbcMinimap extends LitElement {
  static override properties = {
    view: { attribute: false },
    source: { attribute: false },
  };

  static override styles = css`
    :host {
      position: absolute;
      top: calc(8px + env(safe-area-inset-top, 0px));
      right: calc(8px + env(safe-area-inset-right, 0px));
      display: block;
      width: clamp(90px, 22%, 160px);
      aspect-ratio: 16 / 9;
      overflow: hidden;
      border: 1px solid rgba(255, 255, 255, 0.7);
      border-radius: 6px;
      background: rgba(0, 0, 0, 0.65);
      touch-action: none;
      cursor: move;
    }
    :host([hidden]) {
      display: none;
    }
    .map {
      position: absolute;
      inset: 0;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    i {
      position: absolute;
      box-sizing: border-box;
      border: 2px solid #ffeb3b;
      pointer-events: none;
    }
    span {
      position: absolute;
      right: 3px;
      bottom: 1px;
      color: #fff;
      font-size: 11px;
      text-shadow: 0 0 3px #000;
      pointer-events: none;
    }
  `;

  declare view: Zoom;
  // The frame to draw: the recording video, the live slot or the still.
  declare source: () => HTMLVideoElement | HTMLImageElement | null;

  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private drawTimer: ReturnType<typeof setInterval> | null = null;
  // Pointer that is panning through the map.
  private pointerId: number | null = null;
  private readonly steps: HTMLCanvasElement[] = [];

  constructor() {
    super();
    this.view = RESET;
    this.source = () => null;
  }

  override disconnectedCallback(): void {
    this.hideNow();
    super.disconnectedCallback();
  }

  // Called by the card on every zoom change; 1x hides the map at once.
  show(view: Zoom): void {
    this.view = view;
    if (view.s <= 1) {
      this.hideNow();
      return;
    }
    this.hidden = false;
    if (this.drawTimer === null)
      this.drawTimer = setInterval(() => this.draw(), DRAW_MS);
    this.restartHold();
  }

  override render() {
    const b = indicator(this.view);
    return html`
      <div
        class="map"
        @pointerdown=${this.onDown}
        @pointermove=${this.onMove}
        @pointerup=${this.onUp}
        @pointercancel=${this.onUp}
      >
        <canvas></canvas>
        <i style="width:${b.w}%;height:${b.h}%;left:${b.l}%;top:${b.t}%"></i>
        <span>${scaleLabel(this.view.s)}</span>
      </div>
    `;
  }

  private hideNow(): void {
    this.clearHold();
    if (this.drawTimer !== null) clearInterval(this.drawTimer);
    this.drawTimer = null;
    this.hidden = true;
  }

  private restartHold(): void {
    this.clearHold();
    if (this.pointerId !== null) return;
    this.holdTimer = setTimeout(() => this.hideNow(), HOLD_MS);
  }

  private clearHold(): void {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  // Halves the frame until it is at most twice the size shown, then draws it centred and fitted.
  private draw(): void {
    const canvas = this.renderRoot.querySelector("canvas");
    const src = this.source();
    const g = canvas?.getContext("2d");
    if (!canvas || !g || !src) return;
    const w =
      src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
    const h =
      src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
    if (!w || !h) return;
    try {
      const cw = canvas.clientWidth || 160;
      const ch = canvas.clientHeight || 90;
      const r = Math.min(devicePixelRatio || 1, 3, 640 / cw);
      let W = Math.round(cw * r);
      let H = Math.round(ch * r);
      const fit = Math.min(W / w, H / h);
      if (fit > 1) {
        W = Math.max(1, Math.floor(W / fit));
        H = Math.max(1, Math.floor(H / fit));
      }
      const k = Math.min(W / w, H / h);
      const dw = w * k;
      const dh = h * k;
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      g.clearRect(0, 0, W, H);
      let from: CanvasImageSource = src;
      let sw = w;
      let sh = h;
      let i = 0;
      while (sw > 2 * dw || sh > 2 * dh) {
        const step = this.steps[i] ?? document.createElement("canvas");
        this.steps[i] = step;
        i ^= 1;
        const nw = Math.max(1, Math.round(sw / 2));
        const nh = Math.max(1, Math.round(sh / 2));
        if (step.width !== nw || step.height !== nh) {
          step.width = nw;
          step.height = nh;
        }
        const sg = step.getContext("2d");
        if (!sg) return;
        sg.imageSmoothingEnabled = true;
        sg.imageSmoothingQuality = "high";
        sg.drawImage(from, 0, 0, nw, nh);
        from = step;
        sw = nw;
        sh = nh;
      }
      g.drawImage(from, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } catch {
      // A frame that cannot be drawn leaves the last one on the map.
    }
  }

  private readonly onDown = (e: PointerEvent): void => {
    this.pointerId = e.pointerId;
    this.clearHold();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Not capturable: the drag ends at the edge.
    }
    this.pan(e);
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (this.pointerId === e.pointerId) this.pan(e);
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (this.pointerId !== e.pointerId) return;
    this.pointerId = null;
    this.restartHold();
  };

  private pan(e: PointerEvent): void {
    const next = centreAt(
      this.view,
      e.clientX,
      e.clientY,
      this.getBoundingClientRect(),
    );
    this.dispatchEvent(new CustomEvent<Zoom>("pan", { detail: next }));
  }
}

if (!customElements.get("lbc-minimap")) {
  customElements.define("lbc-minimap", LbcMinimap);
}
