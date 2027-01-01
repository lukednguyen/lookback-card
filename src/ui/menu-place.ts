// Where the quality menu goes, from the button rect and the viewport. Pure, so it can be unit tested.

export interface PlaceInput {
  button: { left: number; top: number; bottom: number };
  menu: { width: number; height: number };
  viewport: { width: number; height: number };
  fullscreen: boolean;
}

export interface Placement {
  left: number;
  // Exactly one of top or bottom is set: top when the menu opens down.
  top: number | null;
  bottom: number | null;
  maxHeight: number;
}

const GAP = 8;
const EDGE = 8;
const CLEAR = 16;

export function placeMenu(input: PlaceInput): Placement {
  const { button, menu, viewport } = input;
  const above = button.top - CLEAR;
  const below = viewport.height - button.bottom - CLEAR;
  // Down if it fits; else up if it fits; else the larger side with scroll. Fullscreen opens up.
  const down =
    !input.fullscreen &&
    (menu.height <= below || (menu.height > above && below > above));
  const left = Math.max(
    EDGE,
    Math.min(button.left, viewport.width - menu.width - EDGE),
  );
  if (down) {
    return {
      left,
      top: button.bottom + GAP,
      bottom: null,
      maxHeight: Math.max(0, below),
    };
  }
  return {
    left,
    top: null,
    bottom: viewport.height - button.top + GAP,
    maxHeight: Math.max(0, above),
  };
}
