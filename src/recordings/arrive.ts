// Media time of a presented frame. A jump of more than 20 s means a seek: the video time is used.
export function frameTime(mediaTime: number, currentTime: number): number {
  return Math.abs(mediaTime - currentTime) > 20 ? currentTime : mediaTime;
}

// Shown position: the last presented frame, but no further than half a second of playback past it.
export function shownPos(
  currentTime: number,
  frame: number | null,
  still: boolean,
  rate: number,
): number {
  return frame === null || still
    ? currentTime
    : Math.min(currentTime, frame + 0.5 * (rate || 1));
}

// Waits for a seek to land near the wanted wall time; asks for up to 5 more seeks, 250 ms apart.
export class Arrival {
  wanted: number | null = null;
  tries = 0;
  private since = 0;
  private last = 0;

  aim(t: number, ms: number): void {
    this.wanted = t;
    this.tries = 0;
    this.last = 0;
    this.since = ms;
  }

  clear(): void {
    this.wanted = null;
  }

  // `at`: wall time of video.currentTime. "seek" asks the caller to seek to `wanted` again.
  check(
    ms: number,
    at: number,
    seeking: boolean,
    paused: boolean,
    rate: number,
  ): "wait" | "seek" | "done" {
    if (this.wanted === null) return "done";
    const d = at - this.wanted;
    const ahead =
      d > 0 &&
      d <=
        1.5 +
          ((ms - (this.last || this.since)) / 1000) * Math.max(1, rate || 1);
    if (!seeking && (Math.abs(d) <= 1.5 || (!paused && ahead))) {
      this.wanted = null;
      return "done";
    }
    if (seeking) return "wait";
    if (this.tries >= 5) {
      this.wanted = null;
      return "done";
    }
    if (this.last !== 0 && ms - this.last < 250) return "wait";
    this.tries += 1;
    this.last = ms;
    return "seek";
  }
}
