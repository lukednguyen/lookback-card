import { css } from "lit";

// Bottom sheet on a phone, centred card from 800 px: shared by the calendar, filter and dialogs.
export const sheetStyles = css`
  dialog {
    box-sizing: border-box;
    position: fixed;
    inset: auto 0 0;
    margin: 0 auto;
    width: 100%;
    max-width: 480px;
    max-height: 85dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 12px 12px calc(20px + env(safe-area-inset-bottom, 0px));
    border: 0;
    border-top: var(--lbc-dl, 0px) solid var(--divider-color);
    border-radius: 20px 20px 0 0;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color);
  }
  dialog:focus {
    outline: none;
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.5);
  }
  @container (min-width: 800px) {
    dialog {
      inset: 0;
      margin: auto;
      height: fit-content;
      border-radius: 20px;
    }
  }
  .x {
    flex: none;
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .x svg {
    width: 24px;
    height: 24px;
    fill: currentColor;
    display: block;
    margin: auto;
  }
  .td {
    min-height: 44px;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--lbc-at, #02708b);
    font: inherit;
    font-size: 17px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;
