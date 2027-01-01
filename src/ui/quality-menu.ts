import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import type { Mode } from "../live/controller";
import type { Quality } from "../live/engine";
import { vi as t } from "../strings";
import { focusRingStyles } from "./focus";
import { mdiCheck } from "./icons";
import { placeMenu } from "./menu-place";

// Hosts narrower than this get the bottom sheet, unless the pointer is a mouse.
const WIDE_PX = 500;
const MOUSE = "(hover: hover) and (pointer: fine)";

// Quality picker. A menu next to the quality button when the card is 500 px or wider or a mouse
// is the pointer, a bottom sheet otherwise. Emits `quality-pick` (detail: Mode) and `quality-close`.
// The menu closes on a pick, Escape, a tap outside, Tab past either end, and any move of the
// button, the card, the viewport or the fullscreen state (checked every frame, since shadow-DOM
// scrolls do not reach window).
export class LbcQualityMenu extends LitElement {
  static override properties = {
    open: { type: Boolean },
    mode: { attribute: false },
    quality: { attribute: false },
    noSub: { type: Boolean },
    anchor: { attribute: false },
    sheet: { state: true },
  };

  static override styles = [
    focusRingStyles,
    css`
    :host {
      display: block;
    }
    .qm[popover] {
      position: fixed;
      inset: auto;
      margin: 0;
      width: 260px;
      max-width: calc(100vw - 16px);
      box-sizing: border-box;
      padding: 4px 0;
      border: 0;
      border-radius: 12px;
      background: var(--card-background-color, #fff);
      color: var(--primary-text-color);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
      font-size: 14px;
      overflow-y: auto;
    }
    dialog.qd {
      position: fixed;
      inset: auto 0 0 0;
      width: 100%;
      max-width: none;
      height: fit-content;
      margin: 0;
      padding: 4px 0 calc(4px + env(safe-area-inset-bottom, 0px));
      box-sizing: border-box;
      border: 0;
      border-top: var(--lbc-dl, 0px) solid var(--divider-color);
      border-radius: 12px 12px 0 0;
      background: var(--card-background-color, #fff);
      color: var(--primary-text-color);
      font-size: 14px;
    }
    dialog.qd:focus,
    .qm:focus {
      outline: none;
    }
    dialog.qd::backdrop {
      background: rgba(0, 0, 0, 0.4);
    }
    .qh {
      padding: 10px 16px 4px;
      font-weight: 600;
      line-height: 17px;
      color: var(--secondary-text-color);
    }
    button {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      min-height: 44px;
      box-sizing: border-box;
      padding: 6px 16px;
      border: 0;
      border-radius: 10px;
      background: none;
      color: inherit;
      text-align: left;
      font: inherit;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.45;
      cursor: default;
    }
    .tx {
      flex: 1;
      min-width: 0;
    }
    .lb {
      display: block;
      font-size: 14px;
      line-height: 17px;
      font-weight: 600;
    }
    .sb {
      display: block;
      font-size: 12px;
      line-height: 15px;
      color: var(--secondary-text-color);
    }
    .ck {
      flex: none;
      width: 24px;
      height: 24px;
      fill: var(--primary-color);
    }
  `,
  ];

  declare open: boolean;
  declare mode: Mode;
  declare quality: Quality;
  declare noSub: boolean;
  // Returns the button that is in the DOM now; read at each use, never cached.
  declare anchor: () => HTMLElement | null;
  declare sheet: boolean;

  private frame = 0;
  private readonly onOutside = (e: PointerEvent): void => {
    const path = e.composedPath();
    const panel = this.panel();
    if (panel && path.includes(panel)) return;
    const button = this.anchor?.();
    if (button && path.includes(button)) return;
    this.dismiss(false);
  };
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      this.dismiss(true);
      return;
    }
    if (e.key !== "Tab") return;
    const items = [
      ...(this.panel()?.querySelectorAll<HTMLButtonElement>(
        "button:not(:disabled)",
      ) ?? []),
    ];
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (!edge || this.shadowRoot?.activeElement !== edge) return;
    e.preventDefault();
    this.dismiss(true);
  };

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("open") && this.open)
      this.sheet =
        this.getBoundingClientRect().width < WIDE_PX &&
        !window.matchMedia?.(MOUSE).matches;
  }

  override updated(changed: PropertyValues): void {
    if (!changed.has("open")) return;
    if (this.open) this.show();
    else this.teardown();
  }

  override disconnectedCallback(): void {
    this.teardown();
    super.disconnectedCallback();
  }

  override render() {
    if (!this.open) return nothing;
    const body = html`
      <div class="qh">${t.quality}</div>
      ${this.options().map(
        (o) => html`
          <button
            type="button"
            role="menuitemradio"
            aria-checked=${o.mode === this.mode ? "true" : "false"}
            ?disabled=${o.disabled}
            @click=${() => this.pick(o.mode)}
          >
            <span class="tx">
              <span class="lb">${o.label}</span>
              <span class="sb">${o.sub}</span>
            </span>
            ${
              o.mode === this.mode
                ? html`<svg class="ck" viewBox="0 0 24 24" aria-hidden="true">
                    <path d=${mdiCheck}></path>
                  </svg>`
                : nothing
            }
          </button>
        `,
      )}
    `;
    return this.sheet
      ? html`<dialog
          class="qd"
          tabindex="-1"
          aria-label=${t.quality}
          @click=${this.onBackdrop}
          @cancel=${this.onCancel}
        >${body}</dialog>`
      : html`<div class="qm" tabindex="-1" popover="manual" role="menu">${body}</div>`;
  }

  private options(): {
    mode: Mode;
    label: string;
    sub: string;
    disabled: boolean;
  }[] {
    const current = this.quality === "sd" ? t.qualitySd : t.qualityHd;
    return [
      {
        mode: "auto",
        label: t.qualityAuto,
        sub: t.playingNow(current),
        disabled: false,
      },
      { mode: "hd", label: t.qualityHd, sub: t.hdHint, disabled: false },
      {
        mode: "sd",
        label: t.qualitySd,
        sub: this.noSub ? t.noSub : t.sdHint,
        disabled: this.noSub,
      },
    ];
  }

  private panel(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".qm, .qd");
  }

  private show(): void {
    const panel = this.panel();
    if (!panel) return;
    if (panel instanceof HTMLDialogElement) panel.showModal();
    else {
      panel.showPopover?.();
      this.place(panel);
    }
    // The panel takes focus, not an item, so no option shows a focus frame on open.
    panel.focus({ preventScroll: true });
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("pointerdown", this.onOutside, true);
    this.watch(this.stateKey());
  }

  private place(panel: HTMLElement): void {
    const button = this.anchor?.()?.getBoundingClientRect();
    if (!button) return;
    const size = panel.getBoundingClientRect();
    const doc = document.documentElement;
    const p = placeMenu({
      button: { left: button.left, top: button.top, bottom: button.bottom },
      menu: { width: size.width, height: size.height },
      viewport: { width: doc.clientWidth, height: doc.clientHeight },
      fullscreen: document.fullscreenElement !== null,
    });
    Object.assign(panel.style, {
      left: `${p.left}px`,
      right: "auto",
      top: p.top === null ? "auto" : `${p.top}px`,
      bottom: p.bottom === null ? "auto" : `${p.bottom}px`,
      maxHeight: `${p.maxHeight}px`,
    });
  }

  private stateKey(): string {
    const button = this.anchor?.()?.getBoundingClientRect();
    const root = this.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : null;
    const doc = document.documentElement;
    return [
      button?.left ?? 0,
      button?.top ?? 0,
      host?.getBoundingClientRect().top ?? 0,
      doc.clientWidth,
      doc.clientHeight,
      document.fullscreenElement !== null ? 1 : 0,
    ]
      .map((v) => Math.round(v))
      .join();
  }

  private watch(key: string): void {
    const frame = (): void => {
      // A button that left the DOM while the menu was open closes the menu.
      const button = this.anchor?.();
      if (!button?.isConnected || this.stateKey() !== key) {
        const inside = this.panel()?.contains(
          this.shadowRoot?.activeElement ?? null,
        );
        this.dismiss(inside === true);
        return;
      }
      this.frame = requestAnimationFrame(frame);
    };
    this.frame = requestAnimationFrame(frame);
  }

  private teardown(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("pointerdown", this.onOutside, true);
  }

  private pick(mode: Mode): void {
    this.dispatchEvent(
      new CustomEvent<Mode>("quality-pick", {
        detail: mode,
        bubbles: true,
        composed: true,
      }),
    );
    this.dismiss(true);
  }

  private dismiss(restoreFocus: boolean): void {
    if (!this.open) return;
    this.teardown();
    if (restoreFocus) this.anchor?.()?.focus({ preventScroll: true });
    this.dispatchEvent(
      new CustomEvent("quality-close", { bubbles: true, composed: true }),
    );
  }

  private onBackdrop(e: Event): void {
    if (e.target === e.currentTarget) this.dismiss(false);
  }

  private onCancel(e: Event): void {
    e.preventDefault();
    this.dismiss(true);
  }
}

if (!customElements.get("lbc-quality-menu")) {
  customElements.define("lbc-quality-menu", LbcQualityMenu);
}
