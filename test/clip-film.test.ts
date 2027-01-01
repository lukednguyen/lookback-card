import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClipFilm, type FilmJob, isBlank } from "../src/clip/film";
import type { Piece } from "../src/recordings/pieces";

// No media in node: the hls source is never reached, the signing is what the test drives.
vi.mock("../src/recordings/hls-source", () => ({
  hlsSupported: () => true,
  HlsSource: class {},
}));

// One RGBA pixel per call, `n` pixels in a row.
function image(pixels: number[][]): Uint8ClampedArray {
  return new Uint8ClampedArray(pixels.flat());
}

function solid(n: number, px: number[]): number[][] {
  return Array.from({ length: n }, () => px);
}

describe("isBlank", () => {
  it("is blank when every pixel is transparent", () => {
    expect(isBlank(image(solid(14400, [0, 0, 0, 0])))).toBe(true);
  });

  it("is blank when every pixel is opaque black", () => {
    expect(isBlank(image(solid(14400, [0, 0, 0, 255])))).toBe(true);
  });

  it("is blank when the only colour is near-black", () => {
    expect(isBlank(image(solid(14400, [8, 8, 8, 255])))).toBe(true);
  });

  it("is not blank for a dark night picture with a few light pixels", () => {
    const px = solid(14400, [2, 2, 2, 255]);
    px[37 * 10] = [200, 180, 150, 255];
    expect(isBlank(image(px))).toBe(false);
  });

  it("is not blank for a normal picture", () => {
    expect(isBlank(image(solid(14400, [120, 130, 140, 255])))).toBe(false);
  });
});

describe("ClipFilm runs", () => {
  beforeEach(() => {
    vi.stubGlobal("document", {
      hidden: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts a new window although the sign of the old one never settles", async () => {
    const signed: string[] = [];
    const sign = (path: string): Promise<string> => {
      signed.push(path);
      return new Promise<string>(() => undefined);
    };
    const film = new ClipFilm(() => undefined);
    // Never reached: the sign does not settle. The cast only satisfies the type.
    const video = {} as HTMLVideoElement;
    const job: FilmJob = {
      key: "a",
      camera: "front",
      w0: 0,
      w1: 800,
      segs: [[0, 1600]] as Piece[],
      recDelay: 0,
      video,
      ready: Promise.resolve(),
      vodPath: (start) => `/vod/${start}`,
      sign,
    };
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    film.start(job);
    await settle();
    expect(signed).toHaveLength(1);
    film.start({ ...job, key: "b", w0: 800, w1: 1600 });
    await settle();
    expect(signed).toHaveLength(2);
    film.abort();
  });
});
