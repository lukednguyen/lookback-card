import { css, html, LitElement } from "lit";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import { mdiClose } from "./icons";
import { caption, fileName } from "./photo";
import { tapOutside } from "./sheet";
import { sheetStyles } from "./sheet.styles";

// Native dialog with the photo taken from the frame. Its button shares the file where the
// browser can share files, else downloads it. Emits `dialog-state` (detail: boolean, true while
// open) so the card keeps its controls shown.
export class LbcPhotoDialog extends LitElement {
  static override styles = [
    sheetStyles,
    focusRingStyles,
    css`
      dialog[open] {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 90dvh;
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
      .x {
        margin-left: auto;
        border: 1px solid var(--divider-color);
        border-radius: 10px;
      }
      .box {
        position: relative;
        width: 100%;
        flex: none;
        aspect-ratio: var(--ar, 4 / 3);
        max-height: calc(90dvh - 182px);
        background: #000;
        border-radius: 10px;
        overflow: hidden;
      }
      .xi {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        margin: 0;
        object-fit: contain;
      }
      .side {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 6px;
      }
      .r2 {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        font-size: 15px;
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
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .act {
        display: flex;
        gap: 6px;
        margin-left: auto;
      }
      .primary {
        min-height: 44px;
        min-width: 44px;
        padding: 0 8px;
        border: 1px solid var(--lbc-ac, #0288a8);
        border-radius: 10px;
        background: var(--lbc-ac, #0288a8);
        color: #fff;
        font: inherit;
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
      }
      .msg {
        margin: 0;
        font-size: 13px;
        color: var(--secondary-text-color);
      }
      .msg:empty {
        display: none;
      }
      @media (max-height: 499px) {
        dialog[open] {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(240px, 320px);
          column-gap: 12px;
          row-gap: 0;
          align-content: start;
          width: 100%;
          max-width: none;
        }
        dialog[open] > * {
          grid-column: 2;
          margin-bottom: 6px;
          min-width: 0;
        }
        dialog[open] > .box {
          grid-column: 1;
          grid-row: 1 / span 8;
          align-self: start;
        }
      }
    `,
  ];

  private blob: Blob | null = null;
  private url = "";
  private name = "";
  private camera = "";
  private at = 0;
  private canShare = false;
  private msg = "";
  private label = "";

  // `label` is the camera's display name for the header; `camera` (the id) names the file.
  open(blob: Blob, camera: string, at: number, label: string): void {
    this.release();
    this.blob = blob;
    this.camera = camera;
    this.label = label;
    this.at = at;
    this.name = fileName(camera, at, "jpg");
    this.url = URL.createObjectURL(blob);
    this.canShare = navigator.canShare?.({
      files: [new File([blob], this.name, { type: "image/jpeg" })],
    });
    this.msg = "";
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const dialog = this.renderRoot.querySelector("dialog");
      if (!dialog || dialog.open) return;
      dialog.showModal();
      this.dispatchEvent(new CustomEvent("dialog-state", { detail: true }));
    });
  }

  close(): void {
    this.renderRoot.querySelector("dialog")?.close();
  }

  override render() {
    return html`
      <dialog
        tabindex="-1"
        autofocus
        aria-label=${t.photoTitle}
        @close=${this.onClose}
        @click=${(e: MouseEvent) => {
          if (tapOutside(e)) this.close();
        }}
      >
        <div class="w">
          <b>${t.photoTitle}</b>
          <span class="nm">${`· ${this.label}`}</span>
          <button
            type="button"
            class="x"
            aria-label=${t.close}
            title=${t.close}
            @click=${this.close}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d=${mdiClose}></path>
            </svg>
          </button>
        </div>
        <div class="box">
          <img
            class="xi"
            alt=${t.photoAlt(this.camera)}
            src=${this.url}
            @load=${this.onLoad}
          />
        </div>
        <div class="side">
          <div class="r2">
            <div class="tb">
              <span class="tl">${t.photoTime}</span>
              <span class="tt">${caption(this.at)}</span>
            </div>
            <div class="act">
              <button type="button" class="primary" @click=${this.save}>
                ${this.canShare ? t.saveOrShare : t.download}
              </button>
            </div>
          </div>
          <p class="msg">${this.msg}</p>
        </div>
      </dialog>
    `;
  }

  private save(): void {
    if (!this.blob) return;
    if (this.canShare) {
      const file = new File([this.blob], this.name, { type: "image/jpeg" });
      navigator.share({ files: [file] }).catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name === "AbortError") return;
        this.msg = t.shareFailed;
        this.requestUpdate();
      });
      return;
    }
    const a = document.createElement("a");
    a.href = this.url;
    a.download = this.name;
    a.click();
  }

  private onLoad(e: Event): void {
    const img = e.target as HTMLImageElement;
    if (!img.naturalWidth) return;
    this.renderRoot
      .querySelector<HTMLElement>(".box")
      ?.style.setProperty("--ar", `${img.naturalWidth} / ${img.naturalHeight}`);
  }

  // Frees the picture and tells the card the dialog is gone.
  private onClose(): void {
    this.release();
    this.dispatchEvent(new CustomEvent("dialog-state", { detail: false }));
  }

  private release(): void {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
    this.blob = null;
  }
}

if (!customElements.get("lbc-photo-dialog")) {
  customElements.define("lbc-photo-dialog", LbcPhotoDialog);
}
