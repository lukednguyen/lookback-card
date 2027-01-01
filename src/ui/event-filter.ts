import { css, html, LitElement } from "lit";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import { mdiClose } from "./icons";
import { tapOutside } from "./sheet";
import { sheetStyles } from "./sheet.styles";

// Native dialog that picks the person whose events are shown. Emits `filter-change`
// (detail: name, "" for all) and `picker-state` (detail: boolean, true while open).
export class LbcEventFilter extends LitElement {
  static override properties = {
    names: { attribute: false },
    current: { attribute: false },
  };

  static override styles = [
    sheetStyles,
    focusRingStyles,
    css`
    .w {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    h4 {
      margin: 14px 4px 8px;
      font-size: 14px;
      font-weight: 400;
      line-height: 17px;
      color: var(--secondary-text-color);
    }
    .names {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 8px;
    }
    .names button {
      min-height: 32px;
      height: 32px;
      padding: 0 12px;
      border: 0;
      border-radius: 10px;
      background: var(--lbc-chip, var(--secondary-background-color));
      color: var(--primary-text-color);
      font: inherit;
      font-size: 14px;
      cursor: pointer;
    }
    .names button.on {
      background: var(--lbc-ac, #0288a8);
      color: #fff;
    }
    .none {
      padding: 36px 0;
      text-align: center;
      color: var(--secondary-text-color);
    }
    `,
  ];

  declare names: string[];
  declare current: string;

  // Opens with `current` marked. The current name is listed even when no event has it now.
  open(names: string[], current: string): void {
    this.names = names;
    this.current = current;
    this.requestUpdate();
    this.renderRoot.querySelector("dialog")?.showModal();
    this.dispatchEvent(new CustomEvent("picker-state", { detail: true }));
  }

  override render() {
    const current = this.current ?? "";
    const names = this.names ?? [];
    const listed =
      current !== "" && !names.includes(current) ? [...names, current] : names;
    return html`
      <dialog
        tabindex="-1"
        autofocus
        aria-label=${t.filterTitle}
        @close=${this.onClose}
        @click=${(e: MouseEvent) => {
          if (tapOutside(e)) this.close();
        }}
      >
        <div class="w">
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
          <button
            type="button"
            class="td"
            ?disabled=${current === ""}
            @click=${() => this.pick("")}
          >
            ${t.clearFilter}
          </button>
        </div>
        ${
          listed.length === 0
            ? html`<div class="none">${t.noNames}</div>`
            : html`<h4>${t.whoLabel}</h4>
              <div class="names">
                <button
                  type="button"
                  class=${current === "" ? "on" : ""}
                  aria-pressed=${current === ""}
                  @click=${() => this.pick("")}
                >
                  ${t.allNames}
                </button>
                ${listed.map(
                  (n) => html`<button
                    type="button"
                    class=${n === current ? "on" : ""}
                    aria-pressed=${n === current}
                    @click=${() => this.pick(n)}
                  >
                    ${n}
                  </button>`,
                )}
              </div>`
        }
      </dialog>
    `;
  }

  private pick(name: string): void {
    this.dispatchEvent(new CustomEvent("filter-change", { detail: name }));
  }

  private close(): void {
    this.renderRoot.querySelector("dialog")?.close();
  }

  private onClose(): void {
    this.dispatchEvent(new CustomEvent("picker-state", { detail: false }));
  }
}

if (!customElements.get("lbc-event-filter")) {
  customElements.define("lbc-event-filter", LbcEventFilter);
}
