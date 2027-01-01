// Auto-hide of the controls on the video. Values from the reference player (P:13-19).

export const IDLE_MOUSE_MS = 3000;
export const IDLE_TOUCH_MS = 5000;
// Outside fullscreen, controls hide this long after the mouse leaves the picture.
export const HOVER_LEAVE_MS = 1000;

export type PointerKind = "mouse" | "touch";

export interface IdleState {
  now: number;
  // Last press or move on the card.
  activeAt: number;
  pointer: PointerKind;
  // When the mouse left the picture, or null while it is not known to have left.
  leftAt: number | null;
  fullscreen: boolean;
  // A menu or dialog is open, paused, or waiting for a tap: the controls stay.
  blocked: boolean;
}

export function shouldHide(s: IdleState): boolean {
  if (s.blocked) return false;
  if (!s.fullscreen && s.leftAt !== null) {
    return s.now - s.leftAt >= HOVER_LEAVE_MS;
  }
  const wait = s.pointer === "mouse" ? IDLE_MOUSE_MS : IDLE_TOUCH_MS;
  return s.now - s.activeAt >= wait;
}
