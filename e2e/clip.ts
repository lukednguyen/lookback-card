import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BASE_URL = "http://localhost:5180";
const CLIP_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../test-results/clip.json",
);

// Records a VP8 WebM clip in the page; runs in the browser, so it must not use Node APIs.
export async function recordClip(): Promise<string[]> {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 180;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  let frame = 0;
  const paint = setInterval(() => {
    frame++;
    ctx.fillStyle = `hsl(${(frame * 7) % 360} 80% 50%)`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, 40);
  const recorder = new MediaRecorder(canvas.captureStream(25), {
    mimeType: "video/webm;codecs=vp8",
  });
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) parts.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start(100);
  await new Promise((resolve) => setTimeout(resolve, 25_000));
  recorder.stop();
  await stopped;
  clearInterval(paint);
  const out: string[] = [];
  for (const b of parts) {
    const bytes = new Uint8Array(await b.arrayBuffer());
    let s = "";
    for (const x of bytes) s += String.fromCharCode(x);
    out.push(btoa(s));
  }
  return out;
}

export function saveClip(chunks: string[]): void {
  mkdirSync(dirname(CLIP_PATH), { recursive: true });
  writeFileSync(CLIP_PATH, JSON.stringify({ chunks }));
}

export function loadClip(): string[] {
  const parsed: unknown = JSON.parse(readFileSync(CLIP_PATH, "utf8"));
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "chunks" in parsed &&
    Array.isArray(parsed.chunks)
  ) {
    return parsed.chunks.filter((c): c is string => typeof c === "string");
  }
  throw new Error(
    "clip.json malformed; run the suite again so global setup records it",
  );
}
