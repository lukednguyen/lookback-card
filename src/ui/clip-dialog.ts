import { css, html, LitElement, nothing } from "lit";
import {
  anchorDownload,
  ClipDownload,
  type ClipState,
  canShareVideo,
} from "../clip/download";
import { ClipFilm, type FilmJob, previewReady } from "../clip/film";
import { ClipPreview } from "../clip/preview";
import {
  clockText,
  coverage,
  type EventSpan,
  initialRange,
  inLoaded,
} from "../clip/range";
import type { Mark } from "../events/rules";
import { pathPart } from "../ha";
import type { Span } from "../recordings/parse";
import { cap, type Piece, posAt, timeAt } from "../recordings/pieces";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import { mdiClose, mdiPause, mdiPlay } from "./icons";
import { fileName } from "./photo";
import { tapOutside } from "./sheet";
import { sheetStyles } from "./sheet.styles";
import "./clip-strip";
import type { LbcClipStrip } from "./clip-strip";

// What the dialog reads from the recording store: the camera, its delay and the spans.
export interface ClipSource {
  instanceId: string;
  camera: string;
  label: string;
  recDelay: number;
  min: number | null;
  recordings(after: number, before: number): Promise<Span[]>;
  sign(path: string): Promise<string>;
}

// Native dialog to cut a clip out of the recordings. Emits `dialog-state` (detail: boolean)
// while open and `clip-close` (detail: text to show on the card, may be empty) on close.
export class LbcClipDialog extends LitElement {
  static override properties = {
    marks: { attribute: false },
  };

  static override styles = [
    sheetStyles,
    focusRingStyles,
    css`
      dialog[open] {
        display: flex;
        flex-direction: column;
        gap: 6px;
        height: fit-content;
        max-height: 90dvh;
        overflow: hidden;
        padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      }
      @container (min-width: 800px) {
        dialog {
          width: min(720px, 90vw);
          max-width: none;
        }
      }
      .w {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 44px;
        margin-bottom: 6px;
      }
      .w b {
        flex: none;
      }
      .nm {
        flex: 0 1000 auto;
        min-width: 0;
        margin-left: -4px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 400;
        color: var(--secondary-text-color);
      }
      .dur {
        flex: 0 1 auto;
        min-width: 0;
        margin-left: auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 14px;
        color: var(--secondary-text-color);
      }
      .x {
        border: 1px solid var(--divider-color);
        border-radius: 10px;
        color: var(--primary-text-color);
      }
      .spin {
        display: inline-block;
        width: 16px;
        height: 16px;
        margin-right: 6px;
        box-sizing: border-box;
        border: 2px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        vertical-align: middle;
        animation: spin 0.8s linear infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .spin {
          animation-duration: 2s;
        }
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      /* Kept rendered (Safari may not present frames of a display:none video), but not seen. */
      .film {
        position: absolute;
        left: 0;
        top: 0;
        width: 2px;
        height: 2px;
        opacity: 0.01;
        pointer-events: none;
        z-index: -1;
      }
      .pvbox {
        position: relative;
        isolation: isolate;
        display: flex;
        align-items: center;
        justify-content: center;
        flex: 0 1 auto;
        width: 100%;
        min-height: 120px;
        aspect-ratio: var(--ar, 16 / 9);
        background: #000;
        border-radius: 10px;
        overflow: hidden;
      }
      .pv {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
      .ld {
        position: absolute;
        z-index: 2;
        left: 50%;
        top: 50%;
        width: 28px;
        height: 28px;
        margin: -14px 0 0 -14px;
        box-sizing: border-box;
        border: 3px solid rgba(255, 255, 255, 0.35);
        border-top-color: #fff;
        border-radius: 50%;
        filter: drop-shadow(0 0 3px #000);
        pointer-events: none;
        animation: spin 0.9s linear infinite;
      }
      @media (prefers-reduced-motion: reduce) {
        .ld {
          animation-duration: 2s;
        }
      }
      lbc-clip-strip {
        display: block;
        flex: none;
        margin-bottom: -22px;
      }
      .tm {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        font-size: 15px;
      }
      .pvplay {
        display: flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: 44px;
        height: 44px;
        min-width: 44px;
        min-height: 44px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: rgba(128, 128, 128, 0.25);
        color: var(--primary-text-color);
        cursor: pointer;
      }
      .pvplay:hover {
        background: rgba(128, 128, 128, 0.35);
      }
      .pvplay:active {
        background: rgba(128, 128, 128, 0.45);
      }
      .pvplay svg {
        width: 26px;
        height: 26px;
        fill: currentColor;
      }
      .tms {
        display: flex;
        align-items: center;
        gap: 16px;
        min-width: 0;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .tb {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      .tl {
        font-size: 12px;
        line-height: 14px;
        color: var(--secondary-text-color);
      }
      .tt {
        font-size: 16px;
        font-weight: 600;
        line-height: 20px;
        color: var(--primary-text-color);
      }
      .act {
        display: flex;
        gap: 6px;
        margin-left: auto;
      }
      .btn {
        min-height: 44px;
        min-width: 44px;
        max-width: 100%;
        padding: 0 8px;
        border: 1px solid var(--divider-color);
        border-radius: 10px;
        background: transparent;
        color: var(--primary-text-color);
        font: inherit;
        font-size: 15px;
        box-sizing: border-box;
        cursor: pointer;
      }
      .primary {
        border-color: var(--lbc-ac, #0288a8);
        background: var(--lbc-ac, #0288a8);
        color: #fff;
        font-weight: 600;
      }
      .sr {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }
      @media (max-height: 499px) {
        dialog[open] {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(240px, 320px);
          grid-template-rows: min-content min-content 1fr;
          align-items: start;
          height: fit-content;
          max-height: 90dvh;
        }
        dialog[open] > * {
          grid-column: 2;
          min-width: 0;
        }
        dialog[open] > .w {
          grid-column: 1 / -1;
        }
        dialog[open] > .pvbox {
          grid-column: 1;
          grid-row: 2 / span 2;
          align-self: stretch;
          aspect-ratio: auto;
          min-height: 160px;
        }
      }
    `,
  ];

  declare marks: Mark[];
  private ctx: (ClipSource & { at: number; event: EventSpan | null }) | null =
    null;
  // Wall-time span of the last read, successful or not; nothing is known before the first one.
  private loaded: [number, number] | null = null;
  private a = 0;
  private b = 0;
  private ph = 0;
  private lo = 0;
  private hi = 0;
  private segs: Piece[] = [];
  private segFailed = false;
  private segBusy = false;
  private segKey = "";
  private preview: ClipPreview | null = null;
  // A failed picture never blocks the range or the download.
  private readonly film = new ClipFilm(() => this.requestUpdate());
  // The preview's own state: pause shows only while it plays, so an ended or reset preview shows play.
  private get playing(): boolean {
    const v = this.renderRoot.querySelector<HTMLVideoElement>("video.pv");
    return v !== null && !v.paused && !v.ended;
  }
  private finishText = "";
  private dl = new ClipDownload({
    changed: () => this.requestUpdate(),
    finished: (text) => this.close(text),
    download: (url, name) => anchorDownload(url, name),
  });

  constructor() {
    super();
    this.marks = [];
  }

  // The range is set from the time on the card and the event under it.
  open(source: ClipSource & { at: number; event: EventSpan | null }): void {
    this.ctx = source;
    this.finishText = "";
    this.lo = Math.ceil(source.min ?? 0);
    this.hi = Math.floor(Date.now() / 1000 - 10);
    [this.a, this.b] = initialRange(
      source.at,
      { lo: this.lo, hi: this.hi },
      source.event,
    );
    this.ph = this.a;
    this.segs = [];
    this.segFailed = false;
    this.loaded = null;
    this.preview?.destroy();
    this.preview = null;
    this.film.reset();
    this.dl.cancel();
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const dialog = this.renderRoot.querySelector("dialog");
      if (!dialog || dialog.open) return;
      dialog.showModal();
      this.dispatchEvent(new CustomEvent("dialog-state", { detail: true }));
      // The strip recentres on the range and asks for the spans of its window.
      this.renderRoot.querySelector<LbcClipStrip>("lbc-clip-strip")?.recentre();
    });
  }

  close(text = ""): void {
    this.finishText = text;
    this.renderRoot.querySelector("dialog")?.close();
  }

  override render() {
    const ctx = this.ctx;
    const st: ClipState = this.dl.state;
    const cover = coverage(this.segs, this.a, this.b);
    const availability = this.segFailed ? "none" : cover;
    const inside = inLoaded(this.loaded, this.a, this.b);
    const len = Math.round(this.b - this.a);
    const now = Date.now() / 1000;
    let status = this.dl.msg;
    if (!status && st === "prep")
      status = `${Math.round(this.dl.bytes / 1048576)} MB`;
    if (!status && st === "pick" && !this.segBusy && inside) {
      if (availability === "none") status = t.clipNoRecording;
      else if (availability === "partial") status = t.clipGaps;
    }
    const busy =
      !this.dl.msg && (st === "prep" || (st === "pick" && this.segBusy));
    return html`
      <dialog
        tabindex="-1"
        autofocus
        aria-label=${t.clipTitle}
        @close=${this.onClose}
        @click=${(e: MouseEvent) => {
          if (tapOutside(e)) this.close();
        }}
      >
        <div class="w">
          <b>${t.clipTitle}</b>
          <span class="nm">${`· ${ctx?.label ?? ""}`}</span>
          <span class="dur" title=${status}
            >${busy ? html`<span class="spin"></span>` : nothing}${status}</span
          >
          <button
            type="button"
            class="x"
            aria-label=${t.close}
            title=${t.close}
            @click=${() => this.close()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d=${mdiClose}></path>
            </svg>
          </button>
        </div>
        <span class="sr">${t.clipSrLabel}</span>
        <div class="pvbox">
          <video
            class="pv"
            playsinline
            muted
            @loadedmetadata=${this.onMeta}
            @timeupdate=${this.onTime}
            @play=${() => this.requestUpdate()}
            @pause=${() => this.requestUpdate()}
            @ended=${() => this.requestUpdate()}
            @emptied=${() => this.requestUpdate()}
            @error=${() => this.requestUpdate()}
          ></video>
          ${this.segBusy ? html`<span class="ld" role="status"></span>` : nothing}
          <video
            class="film"
            muted
            playsinline
            tabindex="-1"
            aria-hidden="true"
          ></video>
        </div>
        <lbc-clip-strip
          .a=${this.a}
          .b=${this.b}
          .ph=${this.ph}
          .lo=${this.lo}
          .hi=${this.hi}
          .segs=${this.segs}
          .loaded=${this.loaded}
          .marks=${this.marks}
          .cells=${[...this.film.cells]}
          @range-change=${this.onRange}
          @playhead=${(e: CustomEvent<number>) => this.onPlayhead(e.detail)}
          @window-change=${this.onWindow}
        ></lbc-clip-strip>
        <div class="tm">
          <button
            type="button"
            class="pvplay"
            aria-label=${this.playing ? t.clipPause : t.clipPlay}
            ?disabled=${!this.preview?.loaded}
            @click=${this.togglePlay}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d=${this.playing ? mdiPause : mdiPlay}></path>
            </svg>
          </button>
          <span class="tms">
            <span class="tb"
              ><span class="tl">${t.clipStart}</span
              ><span class="tt">${clockText(this.a, now)}</span></span
            >
            <span class="tb"
              ><span class="tl">${t.clipEnd}</span
              ><span class="tt">${clockText(this.b, now)}</span></span
            >
          </span>
          <div class="act">
            ${
              st === "prep" || st === "ready"
                ? html`<button
                    type="button"
                    class="btn"
                    @click=${() => this.dl.cancel()}
                  >
                    ${t.clipCancel}
                  </button>`
                : nothing
            }
            ${this.primaryButton(availability, len, inside)}
          </div>
        </div>
      </dialog>
    `;
  }

  private primaryButton(availability: string, len: number, inside: boolean) {
    const st = this.dl.state;
    if (st === "ready")
      return html`<button
        type="button"
        class="btn primary"
        @click=${() => this.dl.share()}
      >
        ${t.clipSaveToDevice}
      </button>`;
    if (st === "prep") return nothing;
    if (st === "err")
      return html`<button
        type="button"
        class="btn primary"
        @click=${() => this.save()}
      >
        ${t.retry}
      </button>`;
    const disabled =
      this.segBusy || !inside || availability === "none" || len < 5;
    return html`<button
      type="button"
      class="btn primary"
      ?disabled=${disabled}
      @click=${() => this.save()}
    >
      ${t.download}
    </button>`;
  }

  private save(): void {
    const ctx = this.ctx;
    if (!ctx || this.dl.state === "prep") return;
    const rd = ctx.recDelay;
    const s = Math.floor(this.a + rd);
    const z = Math.ceil(this.b + rd);
    const name = fileName(ctx.camera, this.a, "mp4");
    const path = `/api/frigate/${pathPart(ctx.instanceId)}/recording/${pathPart(ctx.camera)}/start/${pathPart(s)}/end/${pathPart(z)}?download=true`;
    void this.dl.save(path, name, (p) => ctx.sign(p), canShareVideo());
  }

  // A failed preview only leaves the picture empty; the range and the download still work.
  private loadPreview(ra: number, rb: number): void {
    const ctx = this.ctx;
    const v = this.renderRoot.querySelector<HTMLVideoElement>("video.pv");
    if (!ctx || !v) return;
    this.preview ??= new ClipPreview(v);
    const path = `/api/frigate/${pathPart(ctx.instanceId)}/vod/${pathPart(ctx.camera)}/start/${pathPart(ra)}/end/${pathPart(rb)}/index.m3u8`;
    void this.preview
      .load(path, posAt(this.segs, this.ph), (p) => ctx.sign(p))
      .finally(() => this.requestUpdate());
  }

  // Pictures of the strip window, from one-second VODs on the hidden video.
  private startFilm(w0: number, w1: number): void {
    const ctx = this.ctx;
    const v = this.renderRoot.querySelector<HTMLVideoElement>("video.film");
    const pv = this.renderRoot.querySelector<HTMLVideoElement>("video.pv");
    if (!ctx || !v || !pv) return;
    const job: FilmJob = {
      key: `${Math.round(w0)}|${Math.round(w1)}`,
      camera: ctx.camera,
      w0,
      w1,
      segs: this.segs,
      recDelay: ctx.recDelay,
      video: v,
      ready: previewReady(pv),
      vodPath: (start) =>
        `/api/frigate/${pathPart(ctx.instanceId)}/vod/${pathPart(ctx.camera)}/start/${pathPart(start)}/end/${pathPart(start + 1)}/index.m3u8`,
      sign: (p) => ctx.sign(p),
    };
    this.film.start(job);
  }

  private togglePlay(): void {
    const v = this.renderRoot.querySelector<HTMLVideoElement>("video.pv");
    if (!v || !this.preview?.loaded) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
  }

  // The picture moves the playhead; the playhead seeks the preview.
  private onPlayhead(at: number): void {
    this.ph = at;
    const v = this.renderRoot.querySelector<HTMLVideoElement>("video.pv");
    if (v && this.preview?.loaded && this.segs.length)
      v.currentTime = posAt(this.segs, at);
    this.requestUpdate();
  }

  private onTime(e: Event): void {
    if (!this.segs.length) return;
    const v = e.target as HTMLVideoElement;
    this.ph = Math.max(
      this.a,
      Math.min(timeAt(this.segs, v.currentTime), this.b),
    );
    this.requestUpdate();
  }

  private onMeta(e: Event): void {
    const v = e.target as HTMLVideoElement;
    if (!v.videoWidth) return;
    this.renderRoot
      .querySelector<HTMLElement>(".pvbox")
      ?.style.setProperty("--ar", `${v.videoWidth} / ${v.videoHeight}`);
  }

  private onRange(e: CustomEvent<[number, number]>): void {
    [this.a, this.b] = e.detail;
    this.ph = Math.max(this.a, Math.min(this.ph, this.b));
    this.requestUpdate();
  }

  // The spans of the strip window, read once per window. A failed read counts as no recording.
  private onWindow(e: CustomEvent<[number, number]>): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const [w0, w1] = e.detail;
    const rd = ctx.recDelay;
    const ra = Math.floor(w0 + rd);
    const rb = Math.ceil(w1 + rd);
    const key = `${ra}|${rb}`;
    this.segKey = key;
    this.segBusy = true;
    this.requestUpdate();
    ctx
      .recordings(ra, rb)
      .then((spans) => {
        if (this.segKey !== key) return;
        this.segs = cap(spans, rd, ra, rb).sort((p, q) => p[0] - q[0]);
        this.segFailed = false;
        this.loaded = [w0, w1];
        this.loadPreview(ra, rb);
        this.startFilm(w0, w1);
      })
      .catch(() => {
        if (this.segKey !== key) return;
        this.segs = [];
        this.segFailed = true;
        this.loaded = [w0, w1];
      })
      .finally(() => {
        if (this.segKey !== key) return;
        this.segBusy = false;
        this.requestUpdate();
      });
  }

  private onClose(): void {
    this.dl.cancel();
    this.film.abort();
    this.preview?.destroy();
    this.preview = null;
    this.requestUpdate();
    this.segKey = "";
    this.dispatchEvent(new CustomEvent("dialog-state", { detail: false }));
    this.dispatchEvent(
      new CustomEvent("clip-close", { detail: this.finishText }),
    );
  }
}

if (!customElements.get("lbc-clip-dialog")) {
  customElements.define("lbc-clip-dialog", LbcClipDialog);
}
