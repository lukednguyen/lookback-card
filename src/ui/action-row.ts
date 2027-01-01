import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import type { Mode } from "../live/controller";
import type { Quality } from "../live/engine";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import {
  mdiCamera,
  mdiContentCut,
  mdiFullscreenExit,
  mdiVolumeHigh,
  mdiVolumeOff,
} from "./icons";
import "./quality-menu";

// Row under the picture: sound, quality or speed, camera, scissors. Camera emits `photo-tap`,
// scissors `clip-tap` (recording only). Emits `sound-toggle`; the quality menu emits
// `quality-pick` (detail: Mode), which bubbles out of the row. `menu-state` (detail: boolean)
// reports when the quality menu opens or closes, so the card keeps its controls shown.
// `overlay` puts the row on the video (fullscreen) and adds the fullscreen button at its right end,
// which emits `fullscreen-toggle`; `idle` hides it with the controls then.
// `alert` shows the alert button first in the group, which emits `alert-tap`.
// `swallowClick` is set by the card when the press that is ending woke hidden controls: no button acts on its click.
export class LbcActionRow extends LitElement {
  static override properties = {
    muted: { type: Boolean },
    quality: { attribute: false },
    mode: { attribute: false },
    noSub: { type: Boolean },
    overlay: { type: Boolean, reflect: true },
    idle: { type: Boolean, reflect: true },
    menuOpen: { state: true },
    swallowClick: { attribute: false },
    // In a recording the speed button replaces the quality button.
    recording: { type: Boolean },
    rate: { attribute: false },
    alert: { type: Boolean, reflect: true },
  };

  static override styles = [
    focusRingStyles,
    css`
    :host {
      display: block;
    }
    :host([idle]) .x {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }
    .x {
      display: flex;
      justify-content: flex-start;
      gap: 8px;
      flex-wrap: nowrap;
      padding: 6px 12px 5px;
      border-bottom: 1px solid var(--divider-color);
      background: var(--secondary-background-color);
      transition:
        opacity 0.2s,
        visibility 0.2s;
    }
    button {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 1 1 0;
      min-width: 0;
      height: 32px;
      min-height: 32px;
      padding: 0;
      border: 0;
      border-radius: 16px;
      background: transparent;
      color: var(--primary-text-color);
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
    }
    /* Touch area taller than the 32 px pill, as in the reference player. */
    button::before {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      height: 44px;
      transform: translateY(-50%);
    }
    button:disabled {
      opacity: 0.4;
      cursor: default;
    }
    @media (hover: hover) {
      .x button:not(:disabled):hover {
        background: rgba(127, 127, 127, 0.2);
      }
    }
    .group {
      display: contents;
    }
    button svg {
      display: block;
      width: 18px;
      height: 18px;
      fill: currentColor;
    }
    /* The alert button keeps its text on one line; the other buttons share the rest. */
    button.alert {
      flex: 0 0 auto;
      padding: 0 10px;
      white-space: nowrap;
    }
    /* Fullscreen only: takes the free space left of it, so it sits at the right end. */
    button.fullscreen {
      margin-left: auto;
    }
    /* Outlined badge around the quality, as in the reference player. */
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      min-width: 24px;
      height: 17px;
      padding: 0 3px;
      border: 1.75px solid currentColor;
      border-radius: 4px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.2px;
      line-height: 13.5px;
    }
    @container (min-width: 700px) {
      @media (min-height: 500px) {
        .x {
          gap: 12px;
          padding: 8px 16px 7px;
        }
        button {
          flex: 0 0 64px;
          height: 40px;
          min-height: 40px;
          border-radius: 20px;
          font-size: 15px;
        }
        .badge {
          min-width: 29px;
          height: 20px;
          border-width: 2px;
          font-size: 12.5px;
          line-height: 16px;
        }
        button svg {
          width: 22px;
          height: 22px;
        }
      }
    }
    /* Fullscreen: the row floats on the video; the group is the dark pill, the fullscreen button sits at its right end. */
    :host([overlay]) .x {
      display: flex;
      align-items: center;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: none;
    }
    :host([overlay]) .group {
      display: flex;
      gap: 8px;
      padding: 4px;
      border-radius: 24px;
      background: rgba(0, 0, 0, 0.55);
    }
    :host([overlay]) button {
      flex: 0 0 56px;
      color: #fff;
    }
    :host([overlay]) button.alert {
      flex: 0 0 auto;
    }
    /* Room for the alert button on a narrow phone. */
    @media (max-width: 480px) {
      :host([overlay][alert]) button:not(.alert) {
        flex-basis: 36px;
      }
    }
    :host([overlay]) button.fullscreen {
      margin-left: auto;
      background: rgba(0, 0, 0, 0.55);
    }
    @media (min-width: 700px) and (min-height: 500px) {
      :host([overlay]) .group {
        gap: 12px;
      }
      :host([overlay]) button {
        flex-basis: 64px;
        height: 40px;
        min-height: 40px;
      }
      :host([overlay]) button.alert {
        flex-basis: auto;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      * {
        transition: none !important;
      }
    }
  `,
  ];

  declare muted: boolean;
  declare quality: Quality;
  declare mode: Mode;
  declare noSub: boolean;
  declare overlay: boolean;
  declare idle: boolean;
  declare menuOpen: boolean;
  declare swallowClick: boolean;
  declare recording: boolean;
  declare rate: number;
  declare alert: boolean;

  // The quality button as it is in the DOM now: in a recording the speed button takes its place.
  private readonly qualityAnchor = (): HTMLButtonElement | null =>
    this.renderRoot.querySelector<HTMLButtonElement>("button.quality");

  override updated(changed: PropertyValues): void {
    if (changed.has("recording") && this.recording && this.menuOpen)
      this.menuOpen = false;
    if (!changed.has("menuOpen")) return;
    this.dispatchEvent(
      new CustomEvent("menu-state", {
        detail: this.menuOpen,
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const label = this.quality === "sd" ? t.qualitySd : t.qualityHd;
    const title = `${t.quality}: ${label}`;
    return html`
      <div class="x">
        <div class="group">
        ${
          this.alert
            ? html`<button
                type="button"
                class="alert"
                @click=${this.onAlert}
              >
                ${t.alertPill}
              </button>`
            : nothing
        }
        <button
          type="button"
          class="sound"
          aria-label=${t.sound}
          title=${t.sound}
          @click=${this.onSound}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d=${this.muted ? mdiVolumeOff : mdiVolumeHigh}></path>
          </svg>
        </button>
        ${
          this.recording
            ? html`<button
                type="button"
                class="speed"
                aria-label=${t.speed}
                title=${t.speed}
                @click=${this.onSpeedClick}
              >
                <span class="badge">${this.rate}x</span>
              </button>`
            : html`<button
                type="button"
                class="quality"
                aria-label=${title}
                title=${title}
                aria-haspopup="menu"
                aria-expanded=${this.menuOpen ? "true" : "false"}
                @click=${this.onQualityClick}
              >
                <span class="badge">${label}</span>
              </button>`
        }
        <button
          type="button"
          class="photo"
          aria-label=${t.photoButton}
          title=${t.photoButton}
          @click=${this.onPhoto}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d=${mdiCamera}></path>
          </svg>
        </button>
        <button
          type="button"
          class="clip"
          aria-label=${t.clipButton}
          title=${t.clipButton}
          ?disabled=${!this.recording}
          @click=${this.onClip}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d=${mdiContentCut}></path>
          </svg>
        </button>
        </div>
        ${
          this.overlay
            ? html`<button
                type="button"
                class="fullscreen"
                aria-label=${t.fullscreen}
                title=${t.fullscreen}
                @click=${this.onFullscreen}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d=${mdiFullscreenExit}></path>
                </svg>
              </button>`
            : nothing
        }
      </div>
      <lbc-quality-menu
        .open=${this.menuOpen}
        .anchor=${this.qualityAnchor}
        .mode=${this.mode}
        .quality=${this.quality}
        ?noSub=${this.noSub}
        @quality-pick=${this.onQualityPick}
        @quality-close=${this.onQualityClose}
      ></lbc-quality-menu>
    `;
  }

  private onAlert(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("alert-tap"));
  }

  private onSound(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("sound-toggle"));
  }

  private onClip(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("clip-tap"));
  }

  private onPhoto(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("photo-tap"));
  }

  private onSpeedClick(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(
      new CustomEvent("rate-cycle", { bubbles: true, composed: true }),
    );
  }

  private onQualityClick(): void {
    if (this.swallowClick) return;
    this.menuOpen = !this.menuOpen;
  }

  // Dispatched on the row itself, synchronously in the click, so the card can request fullscreen.
  private onFullscreen(): void {
    if (this.swallowClick) return;
    this.dispatchEvent(new CustomEvent("fullscreen-toggle"));
  }

  private onQualityPick(): void {
    this.menuOpen = false;
  }

  private onQualityClose(): void {
    this.menuOpen = false;
  }
}

if (!customElements.get("lbc-action-row")) {
  customElements.define("lbc-action-row", LbcActionRow);
}
