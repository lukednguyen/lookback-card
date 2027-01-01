import { css } from "lit";
import { focusRingStyles } from "./ui/focus";

export const cardStyles = [
  focusRingStyles,
  css`
  :host {
    display: block;
    container-type: inline-size;
    /* Room so the sticky parts start below the header even when the card sits higher on the page. */
    padding-top: var(--room, 0px);
  }
  ha-card {
    display: block;
    overflow: clip;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    color: var(--primary-text-color);
    border: 1px solid var(--divider-color);
    border-radius: var(--ha-card-border-radius, 12px);
  }
  :host([fw]) ha-card {
    border-left: 0;
    border-right: 0;
    border-radius: 0;
  }
  .frame {
    position: relative;
    --top0: calc(
      var(--header-height, 56px) +
        var(--safe-area-inset-top, env(safe-area-inset-top, 0px))
    );
    --lbc-ac: #0288a8;
    --lbc-at: #02708b;
    --lbc-chip: var(--secondary-background-color);
    --lbc-dl: 0px;
  }
  .frame.dark {
    --lbc-at: #4fc3dc;
    --lbc-chip: rgba(255, 255, 255, 0.1);
    --lbc-dl: 1px;
  }
  .stage {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #000;
    overflow: hidden;
  }
  /* The picture zooms as one layer; the controls, hint and minimap stay put. */
  .zoom {
    position: absolute;
    inset: 0;
    transform-origin: 0 0;
  }
  /* At 1x a vertical swipe scrolls the page; zoomed, the picture takes every touch. */
  .picture {
    position: relative;
    width: 100%;
    --band: 16px;
    padding-bottom: var(--band);
    background: #000;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .picture.zoomed {
    touch-action: none;
  }
  .slot,
  .still {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .slot {
    opacity: 0;
  }
  .slot.shown {
    opacity: 1;
  }
  .rec {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .loading {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: center;
    justify-content: center;
    padding: 0 16px;
    font-size: 16px;
    color: #fff;
    text-shadow: 0 0 3px rgba(0, 0, 0, 0.6);
    pointer-events: none;
  }
  .loading::before {
    content: "";
    width: 34px;
    height: 34px;
    box-sizing: border-box;
    border: 3px solid rgba(255, 255, 255, 0.35);
    border-top-color: #fff;
    border-radius: 50%;
    filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.6));
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .loading::before {
      animation-duration: 2s;
    }
    .picture::after,
    .frame:fullscreen lbc-timeline,
    .frame:fullscreen lbc-action-row {
      transition: none;
    }
  }
  .loading[hidden] {
    display: none;
  }
  /* Outside fullscreen the card is one column; from 800 px it becomes two (see below). */
  .side {
    min-width: 0;
  }
  .dialogs {
    position: absolute;
    width: 0;
    height: 0;
  }
  .frame:not(:fullscreen) .sticky {
    position: sticky;
    top: var(--top0);
    z-index: 2;
    background: var(--ha-card-background, var(--card-background-color, #fff));
  }
  .frame:not(:fullscreen) .daybar {
    position: sticky;
    top: calc(var(--top0) + var(--pk, 0px) + var(--th, 0px));
    z-index: 1;
    background: var(--ha-card-background, var(--card-background-color, #fff));
    box-shadow: 0 -2px
      var(--ha-card-background, var(--card-background-color, #fff));
  }
  .frame:not(:fullscreen) lbc-event-list {
    display: block;
    --list-top: calc(
      var(--top0) + var(--pk, 0px) + var(--th, 0px) + var(--sk, 0px)
    );
    min-height: max(120px, calc(100dvh - var(--list-top)));
  }
  @container (min-width: 800px) {
    .frame:not(:fullscreen) {
      display: grid;
      grid-template-rows: var(--pk, auto) auto;
      align-items: start;
      grid-template-columns:
        min(
          calc(100% - 300px),
          max(
            480px,
            calc(
              (
                  100dvh - var(--header-height, 56px) - var(
                      --safe-area-inset-top,
                      env(safe-area-inset-top, 0px)
                    ) - var(--pk, 0px) - var(--ct, 104px)
                ) *
                16 / 9
            )
          )
        )
        minmax(300px, 1fr);
    }
    .frame:not(:fullscreen) .sticky {
      display: contents;
    }
    .frame:not(:fullscreen) lbc-camera-strip {
      grid-row: 1 / span 2;
      grid-column: 1 / -1;
      align-self: start;
      position: sticky;
      top: var(--top0);
      z-index: 3;
      background: var(--ha-card-background, var(--card-background-color, #fff));
    }
    .frame:not(:fullscreen) .top {
      grid-row: 2;
      grid-column: 1;
      min-width: 0;
      position: sticky;
      top: calc(var(--top0) + var(--pk, 0px));
      z-index: 2;
      background: var(--ha-card-background, var(--card-background-color, #fff));
    }
    .frame:not(:fullscreen) .side {
      grid-row: 2;
      grid-column: 2;
    }
    .frame:not(:fullscreen) .daybar {
      top: calc(var(--top0) + var(--pk, 0px));
      box-shadow: none;
    }
    .frame:not(:fullscreen) lbc-event-list {
      --list-top: calc(var(--top0) + var(--pk, 0px) + var(--sk, 0px));
    }
  }
  @media (max-height: 499px) {
    .frame:not(:fullscreen) .sticky {
      display: contents;
    }
    .frame:not(:fullscreen) lbc-camera-strip {
      position: static;
    }
    .frame:not(:fullscreen) .top {
      position: sticky;
      top: calc(var(--top0) + var(--pk, 0px));
      z-index: 2;
      background: var(--ha-card-background, var(--card-background-color, #fff));
    }
  }
  @media (max-height: 499px) {
    @container (min-width: 800px) {
      .frame:not(:fullscreen) {
        grid-template-rows: auto auto;
      }
      .frame:not(:fullscreen) lbc-camera-strip {
        grid-row: 1;
      }
    }
  }
  /* Timeline over the bottom 40 px of the picture, as in the old card. */
  .frame:not(:fullscreen) .picture lbc-timeline {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 40px;
    z-index: 1;
  }
  /* Soft scrim behind the controls, as in the reference player; fades with them. */
  .picture::after {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: var(--band);
    pointer-events: none;
    background: linear-gradient(
      rgba(0, 0, 0, 0.2),
      rgba(0, 0, 0, 0.15) 35%,
      rgba(0, 0, 0, 0.15) 65%,
      rgba(0, 0, 0, 0.55)
    );
    transition: opacity 0.2s;
  }
  .picture.quiet::after {
    opacity: 0;
  }
  /* Controls layer above the timeline, and the hint above it too. */
  .stage lbc-video-controls,
  .stage lbc-minimap,
  .hint {
    z-index: 2;
  }
  /* Cursor hidden with the controls: fullscreen covers the whole screen, otherwise only the picture. */
  .stage.idle,
  .frame.idle:fullscreen {
    cursor: none;
  }
  .stage.idle *,
  .frame.idle:fullscreen * {
    cursor: none;
  }
  /* Fullscreen: the frame fills the screen, the picture fills the frame and the strip is left out. */
  .frame:fullscreen {
    width: 100%;
    height: 100%;
    background: #000;
  }
  .frame:fullscreen lbc-camera-strip {
    display: none;
  }
  .frame:fullscreen .picture {
    position: absolute;
    inset: 0;
  }
  .frame:fullscreen .stage {
    width: 100%;
    height: 100%;
    aspect-ratio: auto;
  }
  .frame:fullscreen .sticky,
  .frame:fullscreen .top {
    display: contents;
  }
  .frame:fullscreen .side {
    display: none;
  }
  .frame:fullscreen .picture {
    padding: 0;
  }
  .frame:fullscreen .picture::after {
    bottom: 0;
  }
  .frame:fullscreen lbc-timeline {
    position: absolute;
    left: var(--il);
    right: var(--ir);
    bottom: calc(var(--ib) + var(--row));
    z-index: 1;
  }
  .frame:fullscreen lbc-action-row {
    position: absolute;
    left: calc(8px + var(--il));
    right: calc(8px + var(--ir));
    bottom: calc(8px + var(--ib));
    z-index: 3;
  }
  .frame:fullscreen lbc-timeline,
  .frame:fullscreen lbc-action-row {
    transition:
      opacity 0.2s,
      visibility 0.2s;
  }
  .frame.idle:fullscreen lbc-timeline,
  .frame.idle:fullscreen lbc-action-row {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }
  .frame:fullscreen {
    --il: env(safe-area-inset-left, 0px);
    --ir: env(safe-area-inset-right, 0px);
    --ib: env(safe-area-inset-bottom, 0px);
    --row: 60px;
    --time-bottom: calc(var(--ib) + var(--row) + 19px);
  }
  .frame.idle:fullscreen {
    --time-opacity: 0;
  }
  /* Kept clear of the fullscreen button in the bottom right corner. */
  .hint {
    position: absolute;
    left: 50%;
    right: auto;
    transform: translateX(-50%);
    bottom: 40px;
    box-sizing: border-box;
    width: max-content;
    max-width: calc(100% - 88px);
    padding: 3px 10px;
    border-radius: 11px;
    background: rgba(0, 0, 0, 0.7);
    color: #fff;
    font-size: 12px;
    text-shadow: 0 0 3px rgba(0, 0, 0, 0.6);
    pointer-events: none;
  }
  @container (min-width: 700px) {
    @media (min-height: 500px) {
      .hint {
        max-width: calc(100% - 120px);
      }
    }
  }
  @media (max-width: 360px) {
    .hint {
      line-height: 14px;
    }
  }
  .hint:empty {
    padding: 0;
    background: none;
  }
  .frame:fullscreen .hint {
    bottom: calc(var(--ib) + var(--row) + 40px);
  }
  @media (max-height: 499px) {
    @container (max-width: 799px) {
      .frame:not(:fullscreen) lbc-event-list {
        --list-top: var(--top0);
        min-height: 120px;
      }
    }
  }
`,
];
