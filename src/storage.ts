import type { Mode } from "./live/controller";
import type { Quality } from "./live/engine";

export const CAMERA_KEY = "lookback-card.camera";
const QUALITY_KEY = "lookback-card.quality-mode";
const AUTO_QUALITY_KEY = "lookback-card.auto-quality";
const AUTO_QUALITY_MS = 12 * 60 * 60 * 1000;

export function readQualityMode(): Mode {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    return v === "hd" || v === "sd" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function writeQualityMode(mode: Mode): void {
  try {
    localStorage.setItem(QUALITY_KEY, mode);
  } catch {
    // Storage can be off; the mode then lasts for this page only.
  }
}

// The quality Auto last showed with a frame, as the start point of the next Auto session.
export function readAutoQuality(): Quality | null {
  try {
    const v: unknown = JSON.parse(
      localStorage.getItem(AUTO_QUALITY_KEY) ?? "null",
    );
    if (
      typeof v !== "object" ||
      v === null ||
      !("quality" in v) ||
      !("at" in v)
    )
      return null;
    const { quality, at } = v;
    if ((quality !== "hd" && quality !== "sd") || typeof at !== "number")
      return null;
    const age = Date.now() - at;
    return age >= 0 && age < AUTO_QUALITY_MS ? quality : null;
  } catch {
    return null;
  }
}

export function writeAutoQuality(quality: Quality): void {
  try {
    localStorage.setItem(
      AUTO_QUALITY_KEY,
      JSON.stringify({ quality, at: Date.now() }),
    );
  } catch {
    // Storage can be off; Auto then starts on HD.
  }
}

export function rememberedCamera(): string | null {
  try {
    return sessionStorage.getItem(CAMERA_KEY);
  } catch {
    return null;
  }
}

export function remember(camera: string): void {
  try {
    sessionStorage.setItem(CAMERA_KEY, camera);
  } catch {
    // Storage can be off (private mode); the card then starts on the first camera.
  }
}
