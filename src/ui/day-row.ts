import { css, html, LitElement } from "lit";
import { vi as t } from "../strings";
import { adjacentDay, dayLabel } from "./calendar";
import { focusRingStyles } from "./focus";
import { mdiChevronLeft, mdiChevronRight, mdiFilterVariant } from "./icons";

// Previous day, date button, next day and the event filter. Emits `day-pick`
// (detail: day start), `calendar-open` and `filter-open`. Prev and next skip to days that have recordings.
export class LbcDayRow extends LitElement {
  static override properties = {
    days: { attribute: false },
    day: { attribute: false },
    filtered: { type: Boolean },
  };

  static override styles = [
    focusRingStyles,
    css`
      :host {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: 4px 12px 4px;
      }
      :host([hidden]) {
        display: none;
      }
      button {
        font: inherit;
        display: inline-flex;
        flex: 0 0 auto;
        align-items: center;
        justify-content: center;
        min-width: 44px;
        height: 32px;
        min-height: 32px;
        padding: 0;
        border: 0;
        border-radius: 10px;
        background: var(--lbc-chip, var(--secondary-background-color));
        color: inherit;
        font-size: 13px;
        cursor: pointer;
      }
      /* The touch area is 44 px tall, the button 32. */
      button {
        position: relative;
      }
      button::before {
        content: "";
        position: absolute;
        inset: -6px 0;
      }
      button:disabled {
        opacity: 0.3;
        cursor: default;
      }
      button svg {
        width: 20px;
        height: 20px;
        fill: currentColor;
      }
      .dt {
        padding: 0 10px;
        font-size: 15px;
        font-variant-numeric: tabular-nums;
      }
      .filter {
        margin-left: auto;
      }
      .filter.on {
        background: var(--lbc-ac, #0288a8);
        color: #fff;
      }
      @container (min-width: 700px) {
        @media (min-height: 500px) {
          :host {
            padding: 8px 16px;
          }
        }
      }
    `,
  ];

  declare days: number[];
  declare day: number;
  // An event filter is set.
  declare filtered: boolean;

  override render() {
    const days = this.days ?? [];
    const prev = adjacentDay(days, this.day, -1);
    const next = adjacentDay(days, this.day, 1);
    return html`
      <button
        type="button"
        class="prev"
        aria-label=${t.prevDay}
        title=${t.prevDay}
        ?disabled=${prev === null}
        @click=${() => this.pick(prev)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d=${mdiChevronLeft}></path>
        </svg>
      </button>
      <button
        type="button"
        class="dt"
        aria-label=${t.pickDay}
        title=${t.pickDay}
        @click=${this.onCalendar}
      >
        ${dayLabel(this.day)}
      </button>
      <button
        type="button"
        class="next"
        aria-label=${t.nextDay}
        title=${t.nextDay}
        ?disabled=${next === null}
        @click=${() => this.pick(next)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d=${mdiChevronRight}></path>
        </svg>
      </button>
      <button
        type="button"
        class="filter ${this.filtered ? "on" : ""}"
        aria-label=${t.filterTitle}
        title=${t.filterTitle}
        @click=${this.onFilter}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d=${mdiFilterVariant}></path>
        </svg>
      </button>
    `;
  }

  private pick(day: number | null): void {
    if (day === null) return;
    this.dispatchEvent(new CustomEvent("day-pick", { detail: day }));
  }

  private onFilter(): void {
    this.dispatchEvent(new CustomEvent("filter-open"));
  }

  private onCalendar(): void {
    this.dispatchEvent(new CustomEvent("calendar-open"));
  }
}

if (!customElements.get("lbc-day-row")) {
  customElements.define("lbc-day-row", LbcDayRow);
}
