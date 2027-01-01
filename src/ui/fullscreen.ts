import { vi as t } from "../strings";

// iPhone video fullscreen is missing from the DOM typings.
export type NativeVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
};

export interface FullscreenHost {
  frame(): HTMLElement | null;
  // The video on screen.
  video(): HTMLVideoElement;
  // Live stills only: fullscreen is refused.
  stillsOnly(): boolean;
  livePaused(): boolean;
  connected(): boolean;
  // Keeps the live connection while iPhone shows its video fullscreen.
  pin(on: boolean): void;
  changed(): void;
  flash(text: string): void;
}

// Frame fullscreen, and iPhone's video-only fullscreen as the fallback. `on` follows the browser.
export class Fullscreen {
  on = false;
  native = false;
  private wasPlaying = false;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly host: FullscreenHost;

  constructor(host: FullscreenHost) {
    this.host = host;
  }

  connect(): void {
    document.addEventListener("fullscreenchange", this.onChange);
  }

  disconnect(): void {
    document.removeEventListener("fullscreenchange", this.onChange);
    if (this.resumeTimer !== null) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.on = false;
    this.native = false;
  }

  toggle(): void {
    if (this.on) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (this.host.stillsOnly()) {
      this.host.flash(t.fullscreenNeedsVideo);
      return;
    }
    const frame = this.host.frame();
    if (frame?.requestFullscreen) {
      frame.requestFullscreen().catch(() => this.enterNative());
      return;
    }
    this.enterNative();
  }

  // Only the video itself can go fullscreen on iPhone.
  enterNative(): void {
    (this.host.video() as NativeVideo).webkitEnterFullscreen?.();
  }

  nativeBegin(v: HTMLVideoElement): void {
    this.native = true;
    this.wasPlaying = !v.paused;
    this.host.pin(true);
  }

  // iOS pauses at exit. A pause the user did not make is undone (P:ytEnd, 300 ms later).
  nativeEnd(v: HTMLVideoElement): void {
    this.native = false;
    this.host.pin(false);
    const was = this.wasPlaying;
    this.wasPlaying = false;
    if (this.resumeTimer !== null) clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (
        !this.host.connected() ||
        !was ||
        this.host.livePaused() ||
        v !== this.host.video()
      )
        return;
      if (v.paused && !v.ended) void v.play().catch(() => undefined);
    }, 300);
  }

  // Read on the frame itself: document.fullscreenElement is the host inside a shadow root.
  private readonly onChange = (): void => {
    const fs = this.host.frame()?.matches(":fullscreen") === true;
    if (fs === this.on) return;
    this.on = fs;
    this.host.changed();
  };
}
