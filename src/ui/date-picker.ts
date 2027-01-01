import { css, html, LitElement } from "lit";
import { dayStart } from "../recordings/pieces";
import { vi as t } from "../strings";
import { monthCells, monthEdges } from "./calendar";
import { focusRingStyles } from "./focus";
import { mdiChevronLeft, mdiChevronRight, mdiClose } from "./icons";
import { tapOutside } from "./sheet";
import { sheetStyles } from "./sheet.styles";

// Native dialog with one month. Recorded days are enabled. Emits `day-pick` (detail: day start)
// and `picker-state` (detail: boolean, true while open) so the card keeps its controls shown.
export class LbcDatePicker extends LitElement {
  static override styles = [
    sheetStyles,
    focusRingStyles,
    css`
    .w {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .mm {
      justify-content: center;
      gap: 12px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--divider-color);
      font-size: 18px;
      font-weight: 700;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      padding-top: 10px;
      text-align: center;
    }
    .wd {
      padding-bottom: 6px;
      font-size: 13px;
      color: var(--secondary-text-color);
    }
    .cell {
      position: relative;
      min-width: 0;
      min-height: 52px;
      padding: 0 0 12px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 17px;
      cursor: pointer;
    }
    .cell b {
      display: inline-flex;
      width: 34px;
      height: 34px;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      font-weight: 400;
    }
    .cell.today {
      color: var(--lbc-at, #02708b);
    }
    .cell.cur b {
      background: var(--lbc-ac, #0288a8);
      color: #fff;
    }
    .cell:not(:disabled)::after {
      content: "";
      position: absolute;
      left: 50%;
      bottom: 5px;
      width: 6px;
      height: 6px;
      margin-left: -3px;
      border-radius: 50%;
      background: var(--lbc-at, #02708b);
    }
    .cell:disabled {
      opacity: 0.4;
      cursor: default;
    }
    .x svg {
      fill: currentColor;
    }
    `,
  ];

  private days: number[] = [];
  private current = 0;
  private shown = new Date();

  // Opens on the month of `current` with `days` enabled.
  open(days: number[], current: number): void {
    this.days = days;
    this.current = current;
    const d = new Date(current * 1000);
    this.shown = new Date(d.getFullYear(), d.getMonth(), 1);
    this.requestUpdate();
    this.renderRoot.querySelector("dialog")?.showModal();
    this.dispatchEvent(new CustomEvent("picker-state", { detail: true }));
  }

  override render() {
    const year = this.shown.getFullYear();
    const month = this.shown.getMonth();
    const cells = monthCells(year, month, new Set(this.days));
    const today = dayStart(Date.now() / 1000);
    const edges = monthEdges(this.days, year, month);
    return html`
      <dialog
        tabindex="-1"
        autofocus
        aria-label=${t.pickDay}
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
            ?disabled=${!this.days.includes(today)}
            @click=${() => this.pick(today)}
          >
            ${t.today}
          </button>
        </div>
        <div class="w mm">
          <button
            type="button"
            class="x"
            aria-label=${t.prevMonth}
            ?disabled=${!edges.before}
            @click=${() => this.shift(-1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d=${mdiChevronLeft}></path>
            </svg>
          </button>
          <span>${t.monthTitle(year, month)}</span>
          <button
            type="button"
            class="x"
            aria-label=${t.nextMonth}
            ?disabled=${!edges.after}
            @click=${() => this.shift(1)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d=${mdiChevronRight}></path>
            </svg>
          </button>
        </div>
        <div class="grid">
          ${t.weekdays.map((w) => html`<span class="wd">${w}</span>`)}
          ${cells.map((c) =>
            c
              ? html`<button
                  type="button"
                  class="cell ${c.start === this.current ? "cur" : ""} ${c.start === today ? "today" : ""}"
                  ?disabled=${!c.enabled}
                  @click=${() => this.pick(c.start)}
                >
                  <b>${c.date}</b>
                </button>`
              : html`<span></span>`,
          )}
        </div>
      </dialog>
    `;
  }

  private shift(dir: number): void {
    this.shown = new Date(
      this.shown.getFullYear(),
      this.shown.getMonth() + dir,
      1,
    );
    this.requestUpdate();
  }

  private pick(day: number): void {
    this.dispatchEvent(new CustomEvent("day-pick", { detail: day }));
    this.close();
  }

  private close(): void {
    this.renderRoot.querySelector("dialog")?.close();
  }

  private onClose(): void {
    this.dispatchEvent(new CustomEvent("picker-state", { detail: false }));
  }
}

if (!customElements.get("lbc-date-picker")) {
  customElements.define("lbc-date-picker", LbcDatePicker);
}
