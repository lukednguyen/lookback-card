import { css } from "lit";

// Outline only for keyboard use: --lbc-kb is set by a key press and cleared by a pointer press.
// Inherited through every shadow root, so each button reads it from its own stylesheet.
export const focusRingStyles = css`
  button:focus-visible {
    outline: var(--lbc-kb, 0px) solid var(--lbc-at, #02708b);
    outline-offset: 2px;
  }
`;

// Same ring for the timeline and clip strip sliders, which are canvases with role="slider".
export const sliderRingStyles = css`
  [role="slider"] {
    outline: none;
    -webkit-tap-highlight-color: transparent;
  }
  [role="slider"]:focus-visible {
    outline: var(--lbc-kb, 0px) solid var(--lbc-at, #02708b);
    outline-offset: -2px;
  }
`;

// Returns the function that removes the listeners.
export function trackKeyboardFocus(): () => void {
  const root = document.documentElement;
  const onKey = (): void => {
    root.style.setProperty("--lbc-kb", "2px");
  };
  const onPointer = (): void => {
    root.style.removeProperty("--lbc-kb");
  };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPointer, true);
  return () => {
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPointer, true);
    root.style.removeProperty("--lbc-kb");
  };
}
