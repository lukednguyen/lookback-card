export type Quality = "hd" | "sd";
export type Slot = 0 | 1;

// `stall` starts one episode (`waiting`, or no new frame for 1 s while playing).
// `resume` ends it when frames flow again.
export type EngineEvent =
  // A frame is on screen, whether or not the video is playing. Once per engine.
  | { type: "presented" }
  | { type: "firstframe" }
  | { type: "stall" }
  | { type: "resume" }
  // arriving: the buffer end moved forward since the previous sample.
  | { type: "lag"; seconds: number; arriving?: boolean }
  // The buffer stayed more than 10 s ahead of the picture for 3 s: reconnect.
  | { type: "buffer" }
  | { type: "error"; reason: "refused" | "socket" | "unsupported" | "media" };

export interface EngineStats {
  bytes: number;
}

export interface LiveEngine {
  readonly video: HTMLVideoElement;
  connect(url: () => Promise<string>): void;
  stats(): Promise<EngineStats>;
  stop(): void;
  on(listener: (e: EngineEvent) => void): () => void;
  // Seconds buffered behind the picture, or null when not measured.
  bufferBehind?(): number | null;
  debugStats?(): {
    floor: number | null;
    ahead: number | null;
    lag: number;
    target: number | null;
    rate: number;
  } | null;
  // True while the start hold keeps the video from playing.
  holding?(): boolean;
  // Buffer target class: sub stream (SD) or main stream (HD). Set before connect.
  setQuality?(q: Quality): void;
}
