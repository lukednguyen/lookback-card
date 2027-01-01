import { css, html, LitElement, nothing } from "lit";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import { mdiCctv } from "./icons";

export interface StripCamera {
  camera: string;
  name: string;
  thumb?: string;
  // The entity is unavailable: the placeholder shows, dimmed, in place of an old picture.
  offline?: boolean;
}

// Thumbnail row for switching cameras. Emits `camera-select` with the index.
export class LbcCameraStrip extends LitElement {
  static override properties = {
    cameras: { attribute: false },
    selected: { type: Number },
  };

  static override styles = [
    focusRingStyles,
    css`
    :host {
      display: block;
      --at: #02708b;
    }
    :host([dark]) {
      --at: #4fc3dc;
    }
    .pk {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(calc((100% - 24px) / 5), 1fr);
      gap: 6px;
      padding: 8px 12px;
      overflow-x: auto;
      scrollbar-width: none;
      border-bottom: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
    }
    .pk::-webkit-scrollbar {
      display: none;
    }
    .cm {
      display: block;
      min-width: 0;
      min-height: 44px;
      padding: 0;
      text-align: left;
      border: 0;
      border-radius: 10px;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .th {
      position: relative;
      display: block;
      aspect-ratio: 16 / 9;
      min-height: 0;
      overflow: hidden;
      border-radius: 10px;
      background: #1c1c1c;
    }
    .th img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .th svg {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 24px;
      height: 24px;
      margin: -12px 0 0 -12px;
      fill: #777;
    }
    .cm.off {
      opacity: 0.5;
    }
    .cm[aria-pressed="true"] .th {
      outline: 2px solid var(--at);
      outline-offset: 2px;
    }
    @container (min-width: 800px) {
      .pk {
        grid-auto-columns: 160px;
        justify-content: start;
      }
    }
    .nm {
      display: block;
      margin-top: 4px;
      font-size: 12px;
      line-height: 16px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--primary-text-color);
    }
    .cm[aria-pressed="true"] .nm {
      color: var(--at);
      font-weight: 700;
    }
  `,
  ];

  declare cameras: StripCamera[];
  declare selected: number;

  override render() {
    return html`
      <div class="pk">
        ${this.cameras.map(
          (c, i) => html`
            <button
              class="cm ${c.offline ? "off" : ""}"
              aria-pressed=${i === this.selected ? "true" : "false"}
              aria-label=${c.offline ? `${c.name} (${t.offline})` : nothing}
              @click=${() => this.pick(i)}
            >
              <span class="th">
                ${
                  c.thumb && !c.offline
                    ? html`<img alt="" src=${c.thumb} />`
                    : html`<svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d=${mdiCctv}></path>
                    </svg>`
                }
              </span>
              <span class="nm">${c.name}</span>
            </button>
          `,
        )}
      </div>
    `;
  }

  private pick(index: number): void {
    this.dispatchEvent(
      new CustomEvent<number>("camera-select", { detail: index }),
    );
  }
}

if (!customElements.get("lbc-camera-strip")) {
  customElements.define("lbc-camera-strip", LbcCameraStrip);
}
