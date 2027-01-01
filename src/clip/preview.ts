import { HlsSource, hlsSupported } from "../recordings/hls-source";

// The clip preview keeps 20 s ahead, as the old card did.
export const PREVIEW_BUFFER_S = 20;

// Plays the clip's VOD in the dialog's own video. A failed preview leaves the picture empty.
export class ClipPreview {
  private src: HlsSource | null = null;
  private gen = 0;
  private readonly video: HTMLVideoElement;

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  // Starts the VOD at `pos` (seconds into it). A newer load drops an older one.
  async load(
    path: string,
    pos: number,
    sign: (path: string) => Promise<string>,
  ): Promise<void> {
    this.destroy();
    if (!hlsSupported()) return;
    const gen = ++this.gen;
    let url: string;
    try {
      url = await sign(path);
    } catch {
      return;
    }
    if (gen !== this.gen) return;
    this.src = new HlsSource(this.video, {
      url,
      path,
      sign,
      startPos: () => pos,
      rate: () => 1,
      wallAt: (p) => p,
      wanted: () => pos,
      onParsed: () => undefined,
      onReady: () => undefined,
      onDead: () => {
        this.src = null;
      },
      maxBuffer: PREVIEW_BUFFER_S,
    });
  }

  destroy(): void {
    this.gen++;
    this.src?.destroy();
    this.src = null;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
  }

  get loaded(): boolean {
    return this.src !== null;
  }
}
