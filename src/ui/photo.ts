import { vi as t } from "../strings";

const pad = (n: number): string => String(n).padStart(2, "0");

// Local time, as the old card: `cam_YYYY-MM-DD_HH-mm-ss.ext`.
export function fileName(camera: string, at: number, ext: string): string {
  const d = new Date(at * 1000);
  return `${camera}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.${ext}`;
}

// Shown next to the picture: the local time as hh:mm:ss.
export function caption(at: number): string {
  const d = new Date(at * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// The frame on screen as a JPEG. Rejects with the text to show when no frame can be drawn.
export function grabFrame(v: HTMLVideoElement): Promise<Blob> {
  const w = v.videoWidth;
  const h = v.videoHeight;
  if (!w || !h || v.readyState < 2) return Promise.reject(new Error(t.noFrame));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error(t.snapFailed));
  try {
    ctx.drawImage(v, 0, 0, w, h);
  } catch {
    return Promise.reject(new Error(t.snapFailed));
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(t.snapFailed))),
      "image/jpeg",
      0.92,
    ),
  );
}
