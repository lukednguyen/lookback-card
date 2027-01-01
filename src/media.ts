import type { Camera } from "./config";
import type { FrigateEvent } from "./events/parse";
import { eventAt } from "./events/rules";
import type { Playback } from "./playback";
import type { LbcClipDialog } from "./ui/clip-dialog";
import { grabFrame } from "./ui/photo";
import type { LbcPhotoDialog } from "./ui/photo-dialog";

export interface MediaHost {
  root(): ParentNode;
  activeVideo(): HTMLVideoElement;
  playback(): Playback;
  camera(): Camera | undefined;
  cameraName(): string;
  instanceId(): string;
  events(): FrigateEvent[];
  flash(text: string): void;
}

// Photo and clip dialogs. Closing a clip puts the recording back at the same time and pause state.
export class Media {
  private back: { at: number; paused: boolean } | null = null;
  private readonly host: MediaHost;

  constructor(host: MediaHost) {
    this.host = host;
  }

  // The time is the playhead in a recording, else now. The frame is taken before the dialog opens.
  photo(): void {
    const pb = this.host.playback();
    const at = pb.playTime || Date.now() / 1000;
    const camera = this.host.camera()?.camera ?? "";
    grabFrame(this.host.activeVideo())
      .then((blob) =>
        this.photoDialog()?.open(blob, camera, at, this.host.cameraName()),
      )
      .catch((e: Error) => this.host.flash(e.message));
  }

  // Only in a recording. The recording pauses while the dialog is open.
  clip(): void {
    const pb = this.host.playback();
    const cam = this.host.camera();
    const store = pb.store;
    const player = pb.player;
    if (pb.mode !== "rec" || !cam || !store || !player) return;
    const at = pb.time;
    this.back = { at, paused: player.paused };
    player.pause();
    const ev = eventAt(this.host.events(), at, Date.now() / 1000);
    this.clipDialog()?.open({
      instanceId: this.host.instanceId(),
      camera: cam.camera,
      label: this.host.cameraName(),
      recDelay: cam.recDelay,
      min: store.min,
      recordings: (after, before) => store.recordings(after, before),
      sign: (path) => store.sign(path),
      at,
      event: ev ? { start: ev.start, end: ev.end } : null,
    });
  }

  clipClosed(text: string): void {
    const back = this.back;
    this.back = null;
    if (text) this.host.flash(text);
    const pb = this.host.playback();
    if (!back || pb.mode !== "rec") return;
    pb.seek(back.at, !back.paused);
  }

  // Camera switch or disconnect: no return to the recording.
  closeAll(): void {
    this.back = null;
    this.photoDialog()?.close();
    this.clipDialog()?.close();
  }

  private photoDialog(): LbcPhotoDialog | null {
    return this.host.root().querySelector<LbcPhotoDialog>("lbc-photo-dialog");
  }

  private clipDialog(): LbcClipDialog | null {
    return this.host.root().querySelector<LbcClipDialog>("lbc-clip-dialog");
  }
}
