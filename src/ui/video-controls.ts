import { css, html, LitElement, nothing } from "lit";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import { mdiFullscreen, mdiPause, mdiPlay } from "./icons";

// Controls over the picture: `Trực tiếp` top left, play or pause in the centre, fullscreen
// bottom right (outside fullscreen only; in fullscreen the action row carries it).
// Sizes and colors from the reference player (P:13-30, 143).
// Emits `play-toggle`, `live-tap` and `fullscreen-toggle`. Hidden controls (`idle`) take no pointer input.
export class LbcVideoControls extends LitElement {
  static override properties = {
    playing: { type: Boolean },
    live: { type: Boolean },
    idle: { type: Boolean, reflect: true },
    fullscreen: { type: Boolean, reflect: true },
    // Set by the card while the loading text shows: the play button is not rendered then.
    loading: { type: Boolean },
    // Set by the card when the press that is ending woke hidden controls: its click is ignored.
    swallowClick: { attribute: false },
    // Clock of the recording shown under the picture; empty in live.
    timeLabel: { attribute: false },
    // Name of the selected camera, shown in fullscreen.
    cameraName: { attribute: false },
    // Seconds per skip button; forward is shown only in a recording (live keeps its space).
    skip: { attribute: false },
    forward: { type: Boolean },
    // Shows the retry button in place of play.
    retry: { type: Boolean },
  };

  static override styles = [
    focusRingStyles,
    css`
      :host {
        position: absolute;
        inset: 0;
        display: block;
        pointer-events: none;
      }
      :host {
        --ftxt: 14px;
      }
      .mid {
        column-gap: 30px;
      }
      .yt {
        --pp: 44px;
        --skip: 34px;
        --btn: 32px;
        --pill: 26px;
        --ipp: 24px;
        --ibtn: 18px;
        --fpill: 12px;
        --edge: 10px;
        position: absolute;
        inset: 0;
        transition:
          opacity 0.2s,
          visibility 0.2s;
        text-shadow: 0 0 4px rgba(0, 0, 0, 0.8);
      }
      @container (min-width: 700px) {
        @media (min-height: 500px) {
          .yt {
            --pp: 64px;
            --skip: 48px;
            --btn: 42px;
            --pill: 34px;
            --ipp: 36px;
            --ibtn: 24px;
            --fpill: 15px;
            --edge: 16px;
          }
          .mid {
            column-gap: 40px;
          }
          .mid .skip {
            font-size: 14px;
          }
        }
      }
      @media (max-width: 360px) {
        .mid {
          column-gap: 16px;
        }
      }
      :host([idle]) .yt {
        opacity: 0;
        visibility: hidden;
      }
      button {
        font: inherit;
        position: absolute;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0;
        padding: 0;
        border: 0;
        color: #fff;
        background: rgba(0, 0, 0, 0.45);
        cursor: pointer;
        pointer-events: auto;
      }
      /* Touch area larger than the drawn button, as in the reference player. */
      button::before {
        content: "";
        position: absolute;
        left: 50%;
        top: 50%;
        width: 44px;
        height: 44px;
        transform: translate(-50%, -50%);
      }
      :host([idle]) button {
        pointer-events: none;
      }
      button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      svg {
        display: block;
        fill: currentColor;
      }
      .time {
        position: absolute;
        left: 0;
        right: 0;
        bottom: var(--time-bottom, 3px);
        text-align: center;
        color: #fff;
        font-size: var(--ftxt);
        font-variant-numeric: tabular-nums;
        text-shadow:
          0 0 4px #000,
          0 0 2px #000;
        pointer-events: none;
        opacity: var(--time-opacity, 1);
      }
      .mid {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        display: grid;
        grid-template-columns: var(--skip) minmax(var(--pp), auto) var(--skip);
        align-items: center;
        justify-items: center;
      }
      /* Relative, so each touch area (::before) sits on its own button. Beats .play and .skip offsets. */
      .mid > button {
        position: relative;
        top: auto;
        left: auto;
        transform: none;
      }
      .skip {
        width: var(--skip);
        height: var(--skip);
        border-radius: 50%;
        background: rgba(0, 0, 0, 0.4);
        color: #fff;
        font-size: 11px;
        font-weight: 600;
      }
      .skip.gone {
        visibility: hidden;
      }
      .pp-gap {
        flex: none;
        width: var(--pp);
        height: var(--pp);
      }
      .retry {
        left: 50%;
        top: calc(50% + 36px);
        transform: translateX(-50%);
        min-height: 44px;
        padding: 0 16px;
        border-radius: 22px;
        border: 1px solid rgba(255, 255, 255, 0.6);
        background: rgba(0, 0, 0, 0.65);
        color: #fff;
        font-size: 13px;
      }
      .tl {
        position: absolute;
        top: var(--edge);
        left: var(--edge);
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .tl > .live {
        position: relative;
        top: auto;
        left: auto;
      }
      .name {
        padding: 4px 10px;
        border-radius: 14px;
        background: rgba(0, 0, 0, 0.45);
        color: #fff;
        font-size: 14px;
        font-weight: 600;
      }
      .live {
        top: var(--edge);
        left: var(--edge);
        height: var(--pill);
        padding: 0 10px;
        border-radius: calc(var(--pill) / 2);
        font-size: var(--fpill);
        font-weight: 500;
        gap: 6px;
      }
      .live i {
        display: block;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #9e9e9e;
        flex: none;
      }
      .live[data-live="on"] i {
        background: #e53935;
      }
      .play {
        top: 50%;
        left: 50%;
        width: var(--pp);
        height: var(--pp);
        border-radius: 50%;
        transform: translate(-50%, -50%);
        background: rgba(0, 0, 0, 0.4);
      }
      .play svg {
        width: var(--ipp);
        height: var(--ipp);
      }
      .fullscreen {
        right: var(--edge);
        bottom: var(--edge);
        width: var(--btn);
        height: var(--btn);
        border-radius: 50%;
      }
      .fullscreen svg {
        width: var(--ibtn);
        height: var(--ibtn);
      }
      :host([fullscreen]) {
        --ftxt: 14px;
      }
      :host([fullscreen]) .skip {
        font-size: 12px;
      }
      :host([fullscreen]) .name {
        text-shadow: none;
      }
      :host([fullscreen]) .yt {
        --pp: 56px;
        --skip: 42px;
        --btn: 38px;
        --pill: 30px;
        --fpill: 13px;
        --ibtn: 22px;
        --ipp: 32px;
        --edge: 10px;
      }
      :host([fullscreen]) .mid {
        column-gap: 30px;
      }
      @media (min-width: 700px) and (min-height: 500px) {
        :host([fullscreen]) {
          --ftxt: 14px;
        }
        :host([fullscreen]) .skip {
          font-size: 15px;
        }
        :host([fullscreen]) .tl {
          gap: 16px;
        }
        :host([fullscreen]) .yt {
          --pp: 72px;
          --skip: 54px;
          --btn: 48px;
          --pill: 38px;
          --fpill: 16px;
          --ibtn: 26px;
          --ipp: 40px;
          --edge: 20px;
        }
        :host([fullscreen]) .mid {
          column-gap: 48px;
        }
      }
      @media (max-width: 360px) {
        :host([fullscreen]) .mid {
          column-gap: 16px;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * {
          transition: none !important;
        }
      }
    `,
  ];

  declare playing: boolean;
  declare live: boolean;
  declare idle: boolean;
  declare fullscreen: boolean;
  declare loading: boolean;
  declare swallowClick: boolean;
  declare timeLabel: string;
  declare cameraName: string;
  declare skip: number;
  declare forward: boolean;
  declare retry: boolean;

  override render() {
    return html`
      <div class="yt">
        <div class="tl">
          <button
            type="button"
            class="live"
            data-live=${this.live ? "on" : "off"}
            aria-label=${t.backToLive}
            title=${t.backToLive}
            @click=${this.onLive}
          >
            <i aria-hidden="true"></i>
            <span>${t.live}</span>
          </button>
          ${
            this.fullscreen
              ? html`<span class="name">${this.cameraName}</span>`
              : nothing
          }
        </div>
        <div class="mid">
          <button
            type="button"
            class="skip back"
            aria-label=${t.skipBackAria(this.skip)}
            title=${t.skipBackAria(this.skip)}
            @click=${this.onSkipBack}
          >
            ${t.skipBack(this.skip)}
          </button>
          ${
            this.retry || this.loading
              ? html`<span class="pp-gap" aria-hidden="true"></span>`
              : html`<button
                  type="button"
                  class="play"
                  data-state=${this.playing ? "pause" : "play"}
                  aria-label=${t.play}
                  title=${t.play}
                  @click=${this.onPlay}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d=${this.playing ? mdiPause : mdiPlay}></path>
                  </svg>
                </button>`
          }
          <button
            type="button"
            class="skip fwd ${this.forward ? "" : "gone"}"
            aria-label=${t.skipForwardAria(this.skip)}
            title=${t.skipForwardAria(this.skip)}
            ?disabled=${!this.forward}
            @click=${this.onSkipForward}
          >
            ${t.skipForward(this.skip)}
          </button>
        </div>
        ${
          this.retry
            ? html`<button type="button" class="retry" @click=${this.onRetry}>
                ${t.retry}
              </button>`
            : nothing
        }
        ${
          this.fullscreen
            ? nothing
            : html`<button
                type="button"
                class="fullscreen"
                aria-label=${t.fullscreen}
                title=${t.fullscreen}
                @click=${this.onFullscreen}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d=${mdiFullscreen}></path>
                </svg>
              </button>`
        }
      </div>
      ${
        this.timeLabel
          ? html`<span class="time">${this.timeLabel}</span>`
          : nothing
      }
    `;
  }

  private onPlay(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("play-toggle"));
  }

  private onLive(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("live-tap"));
  }

  private onSkipBack(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("skip-back"));
  }

  private onSkipForward(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("skip-forward"));
  }

  private onRetry(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("retry-tap"));
  }

  private onFullscreen(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("fullscreen-toggle"));
  }
}

if (!customElements.get("lbc-video-controls")) {
  customElements.define("lbc-video-controls", LbcVideoControls);
}
