import { vi } from "../strings";

// A jump shorter than this is silent: the picture is close to the time asked for.
export const JUMP_MIN_S = 10;

const z = (n: number): string => String(n).padStart(2, "0");

// The notice for a recording opened at `played` instead of `asked` (wall time, seconds), or null.
// Seconds show for both times when their minutes are equal.
export function jumpNote(asked: number, played: number): string | null {
  if (Math.abs(played - asked) < JUMP_MIN_S) return null;
  const a = new Date(asked * 1000);
  const p = new Date(played * 1000);
  const sameMinute =
    a.getHours() === p.getHours() && a.getMinutes() === p.getMinutes();
  const clock = (d: Date): string =>
    `${z(d.getHours())}:${z(d.getMinutes())}${sameMinute ? `:${z(d.getSeconds())}` : ""}`;
  return vi.jumpedToRecording(clock(a), clock(p));
}
