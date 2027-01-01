import { describe, expect, it } from "vitest";
import {
  cap,
  nearestPiece,
  type Piece,
  playLen,
  posAt,
  timeAt,
} from "../src/recordings/pieces";

// Recording starts are whole seconds, as the integer rule needs. RD is the card's recording delay:
// a recording's first frame is card time start + 0.5 - RD.
const RD = 0.5;
const LEN = 10.013666;
const NINE = new Set([30, 90, 150, 210]);
const ELEVEN = new Set([60, 120, 180, 240]);

function spansFrom(count: number, len: number, base: number) {
  const spans: { start: number; end: number }[] = [];
  let s = base;
  for (let i = 0; i < count; i++) {
    spans.push({ start: s, end: s + len });
    s += NINE.has(i) ? 9 : ELEVEN.has(i) ? 11 : 10;
  }
  return spans;
}

// Playhead position where each piece starts: the sum of the playable lengths before it.
function starts(pieces: Piece[]): number[] {
  const out: number[] = [];
  let pos = 0;
  for (const p of pieces) {
    out.push(pos);
    pos += playLen(p);
  }
  return out;
}

function expectFirstFrames(
  spans: { start: number; end: number }[],
  pieces: Piece[],
  tol: number,
): void {
  const at = starts(pieces);
  spans.forEach((sp, k) => {
    const want = sp.start + 0.5 - RD;
    const got = timeAt(pieces, at[k] ?? 0);
    expect(Math.abs(got - want), `recording ${k}`).toBeLessThan(tol);
  });
}

// Checked at times inside a piece; a gap time lands on the piece edge by design.
function expectRoundTrip(
  pieces: Piece[],
  spans: { start: number; end: number }[],
): void {
  let checked = 0;
  for (const sp of spans) {
    for (const off of [0.5, 3.3, 7.9]) {
      const t = sp.start + off - RD;
      if (!pieces.some(([s, e]) => t >= s && t <= e)) continue;
      checked++;
      expect(Math.abs(timeAt(pieces, posAt(pieces, t)) - t)).toBeLessThan(0.02);
    }
  }
  expect(checked).toBeGreaterThan(0);
}

function allPieces(spans: { start: number; end: number }[]): Piece[] {
  return cap(spans, RD, spans[0]?.start ?? 0, (spans.at(-1)?.end ?? 0) + 1);
}

describe("overlapping recordings", () => {
  for (const len of [LEN, 9.9867, 9.9997]) {
    it(`keeps every first frame within 0.6 s over 329 recordings of ${len} s`, () => {
      const spans = spansFrom(329, len, 1_700_000_000);
      const pieces = allPieces(spans);
      expect(pieces).toHaveLength(329);
      expectFirstFrames(spans, pieces, 0.6);
      expectRoundTrip(pieces, spans.slice(0, 40));
    });
  }

  it("does not move a piece's start to the previous end, and keeps its full playable length", () => {
    const spans = spansFrom(20, LEN, 1_700_000_000);
    const pieces = allPieces(spans);
    const first = pieces[0];
    const second = pieces[1];
    if (!first || !second) throw new Error("two pieces expected");
    // The 10 s step overlaps by 0.0137 s: the earlier wall range ends at the next start.
    expect(first[1]).toBeCloseTo(second[0], 9);
    expect(playLen(first)).toBeCloseTo(LEN, 6);
  });

  it("keeps starts strictly increasing with at least 0.1 s between them", () => {
    const pieces = allPieces(spansFrom(60, LEN, 1_700_000_000));
    for (let i = 1; i < pieces.length; i++) {
      const prev = pieces[i - 1];
      const cur = pieces[i];
      if (!prev || !cur) continue;
      expect(cur[0]).toBeGreaterThan(prev[0] + 0.1 - 1e-9);
    }
  });

  it("handles a real 30 s gap, with no drift across it", () => {
    const a = spansFrom(30, LEN, 1_700_000_000);
    const base = (a.at(-1)?.start ?? 0) + 40;
    const spans = [...a, ...spansFrom(30, LEN, base)];
    const pieces = allPieces(spans);
    expectFirstFrames(spans, pieces, 0.6);
    expectRoundTrip(pieces, spans);
  });

  it("clips a window at both ends and keeps the wall time right", () => {
    const spans = spansFrom(200, LEN, 1_700_000_000);
    const ra = (spans[10]?.start ?? 0) + RD + 2;
    const rb = (spans[150]?.start ?? 0) + RD + 5;
    const pieces = cap(spans, RD, ra, rb);
    const first = pieces[0];
    if (!first) throw new Error("pieces expected");
    expect(Math.abs(first[0] - (ra - RD))).toBeLessThanOrEqual(0.6);
    expectRoundTrip(pieces, spans.slice(11, 150));
  });

  it("nearestPiece still lands on a piece edge for a gap time", () => {
    const spans = spansFrom(30, LEN, 1_700_000_000);
    const pieces = allPieces(spans);
    const gap = (spans[5]?.end ?? 0) + 3;
    const edge = nearestPiece(pieces, gap);
    // The edge is a piece start, or 10 s before a piece end (as nearestPiece has always done).
    expect(
      pieces.some(
        ([s, e]) =>
          Math.abs(edge - s) < 1e-6 ||
          Math.abs(edge - Math.max(s, e - 10)) < 1e-6,
      ),
    ).toBe(true);
  });
});
