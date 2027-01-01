export interface Link {
  camera: string;
  // Unix seconds of the event the link opens.
  t: number;
}

// What the address names: a known camera always, a time only when it is valid.
export interface Address {
  camera: string;
  t: number | null;
}

// A link may be at most this far ahead of now, and at most this old, in seconds.
const MAX_AHEAD_S = 60;
const MAX_AGE_S = 604800;

// The link in the address: ?cam=<camera>&t=<unix>. Null when the camera is unknown.
// t is null when it is missing, not a number, or out of range; the camera is still used.
export function readLink(
  search: string,
  cameras: string[],
  now: number,
): Address | null {
  const q = new URLSearchParams(search);
  const camera = q.get("cam") ?? "";
  const t = Number(q.get("t"));
  if (!cameras.includes(camera)) return null;
  const valid = t > 0 && t <= now + MAX_AHEAD_S && t >= now - MAX_AGE_S;
  return { camera, t: valid ? t : null };
}

// The address search without cam and t. Other parameters stay.
export function stripLink(search: string): string {
  const q = new URLSearchParams(search);
  q.delete("cam");
  q.delete("t");
  const rest = q.toString();
  return rest === "" ? "" : `?${rest}`;
}
