// Waits between tries of an event picture, in ms, after this many failed tries in a row.
const WAITS_MS = [2_000, 5_000, 15_000, 60_000];

export function retryDelayMs(failures: number): number {
  const i = Math.min(Math.max(failures, 1), WAITS_MS.length) - 1;
  return WAITS_MS[i] ?? 60_000;
}
