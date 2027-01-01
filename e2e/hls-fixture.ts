import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// A 60 s VP9 fMP4 HLS recording, made with ffmpeg once per run. Node only: never imported by the page.
// Time mapping: playhead 0 of a playlist is the window start; the fixture repeats every FIXTURE_S seconds.

const HERE = dirname(fileURLToPath(import.meta.url));
export const FIXTURE_DIR = resolve(HERE, "../test-results/hls-fixture");
export const FIXTURE_S = 60;

export interface Fixture {
  initName: string;
  segments: { name: string; duration: number }[];
}

function run(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr}`);
  return r.stdout;
}

// Fails with a clear message when ffmpeg or its VP9 encoder is missing.
function requireFfmpeg(): void {
  try {
    run("ffmpeg", ["-hide_banner", "-version"]);
  } catch {
    throw new Error(
      "e2e: ffmpeg is not installed or not on PATH; install ffmpeg (with libvpx-vp9) to run the recording tests",
    );
  }
  if (!run("ffmpeg", ["-hide_banner", "-encoders"]).includes("libvpx-vp9"))
    throw new Error(
      "e2e: this ffmpeg has no libvpx-vp9 encoder; install an ffmpeg build with VP9 support",
    );
}

// Builds the fixture from scratch: 10 fps test pattern, keyframe every second, 2 s fMP4 segments, no audio.
export function buildFixture(): Fixture {
  requireFfmpeg();
  rmSync(FIXTURE_DIR, { recursive: true, force: true });
  mkdirSync(FIXTURE_DIR, { recursive: true });
  run("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=10",
    "-t",
    String(FIXTURE_S),
    "-an",
    "-c:v",
    "libvpx-vp9",
    "-deadline",
    "realtime",
    "-cpu-used",
    "8",
    "-g",
    "10",
    "-keyint_min",
    "10",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    "300k",
    "-f",
    "hls",
    "-hls_time",
    "2",
    "-hls_playlist_type",
    "vod",
    "-hls_segment_type",
    "fmp4",
    "-hls_fmp4_init_filename",
    "init.mp4",
    "-hls_segment_filename",
    resolve(FIXTURE_DIR, "seg%03d.m4s"),
    resolve(FIXTURE_DIR, "index.m3u8"),
  ]);
  return readFixture();
}

// Reads the segment names and durations the ffmpeg run wrote.
export function readFixture(): Fixture {
  const m3u8 = resolve(FIXTURE_DIR, "index.m3u8");
  if (!existsSync(m3u8))
    throw new Error(`e2e: fixture playlist missing at ${m3u8}`);
  const lines = readFileSync(m3u8, "utf8").split("\n");
  const segments: { name: string; duration: number }[] = [];
  let duration = 0;
  for (const line of lines) {
    if (line.startsWith("#EXTINF:"))
      duration = Number.parseFloat(line.slice(8));
    else if (line.endsWith(".m4s"))
      segments.push({ name: line.trim(), duration });
  }
  if (segments.length === 0) throw new Error("e2e: fixture has no segments");
  return { initName: "init.mp4", segments };
}

// Playlist for [ra, rb): fixture segments in order, repeated with a discontinuity per cycle, until the window is covered.
export function playlistFor(
  fx: Fixture,
  base: string,
  ra: number,
  rb: number,
): string {
  const need = Math.max(0, rb - ra);
  const out = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    "#EXT-X-TARGETDURATION:2",
    "#EXT-X-MEDIA-SEQUENCE:0",
    `#EXT-X-MAP:URI="${base}/${fx.initName}"`,
  ];
  let total = 0;
  let cycle = 0;
  while (total < need) {
    if (cycle > 0) out.push("#EXT-X-DISCONTINUITY");
    for (const seg of fx.segments) {
      if (total >= need) break;
      out.push(`#EXTINF:${seg.duration.toFixed(3)},`, `${base}/${seg.name}`);
      total += seg.duration;
    }
    cycle++;
  }
  out.push("#EXT-X-ENDLIST");
  return `${out.join("\n")}\n`;
}
