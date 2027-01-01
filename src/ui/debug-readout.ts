import { css, html, LitElement } from "lit";

// Timing readout over the picture. Rendered only with `debug: true`; never takes pointer input.
export class LbcDebugReadout extends LitElement {
  static override properties = {
    lines: { attribute: false },
  };

  static override styles = css`
    :host {
      position: absolute;
      left: 4px;
      top: 48px;
      z-index: 4;
      pointer-events: none;
      white-space: pre;
      font: 11px/13px monospace;
      color: #fff;
      background: rgba(0, 0, 0, 0.65);
      padding: 4px;
    }
  `;

  declare lines: string[];

  override render() {
    return html`${(this.lines ?? []).join("\n")}`;
  }
}

if (!customElements.get("lbc-debug")) {
  customElements.define("lbc-debug", LbcDebugReadout);
}
