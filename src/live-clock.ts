// Live time: now minus the delay and the seconds buffered behind the picture.
export function liveAt(
  now: number,
  delay: number,
  behind: number | null,
): number {
  return now - Math.max(0, (behind ?? 0) + delay);
}

// Steps at most 0.375 s per tick forward and never back; a jump of 0.5 s or more is taken at once.
export function smoothLive(prev: number | null, next: number): number {
  if (prev === null || Math.abs(next - prev) >= 0.5) return next;
  return next > prev ? Math.min(next, prev + 0.375) : prev;
}

export class LiveClock {
  private last: number | null = null;

  tick(
    now: number,
    delay: number,
    behind: number | null,
    held: boolean,
  ): number {
    if (held && this.last !== null) return this.last;
    this.last = smoothLive(this.last, liveAt(now, delay, behind));
    return this.last;
  }

  reset(): void {
    this.last = null;
  }
}
