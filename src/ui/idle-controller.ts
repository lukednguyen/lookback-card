import { type PointerKind, shouldHide } from "./idle";

const IDLE_CHECK_MS = 500;

export interface IdleHost {
  // Paused, waiting, a menu or a picker open: the controls stay shown.
  blocked(): boolean;
  fullscreen(): boolean;
  changed(): void;
}

// Hides the controls and the cursor after a still pointer. Touch and mouse have their own waits.
export class IdleController {
  // The controls are hidden.
  idle = false;
  // The last press found the controls hidden: its click wakes them and must not press a button.
  wake = false;
  private pointer: PointerKind = matchMedia("(pointer: coarse)").matches
    ? "touch"
    : "mouse";
  private activeAt = Date.now();
  private leftAt: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly host: IdleHost;

  constructor(host: IdleHost) {
    this.host = host;
  }

  start(): void {
    if (this.timer === null)
      this.timer = setInterval(() => this.check(), IDLE_CHECK_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  // Any activity shows the controls at once.
  activity(): void {
    this.activeAt = Date.now();
    if (!this.idle) return;
    this.idle = false;
    this.host.changed();
  }

  // A tap ends the wake press.
  clearWake(): void {
    if (!this.wake) return;
    this.wake = false;
    this.host.changed();
  }

  readonly onPointer = (e: PointerEvent): void => {
    this.pointer = e.pointerType === "mouse" ? "mouse" : "touch";
    this.leftAt = null;
    this.activeAt = Date.now();
    if (e.type === "pointerdown") {
      this.wake = this.idle;
      this.host.changed();
    }
    if (!this.idle) return;
    this.idle = false;
    this.host.changed();
  };

  readonly onStageLeave = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse") return;
    this.leftAt = Date.now();
  };

  private check(): void {
    const hide = shouldHide({
      now: Date.now(),
      activeAt: this.activeAt,
      pointer: this.pointer,
      leftAt: this.leftAt,
      fullscreen: this.host.fullscreen(),
      blocked: this.host.blocked(),
    });
    if (hide === this.idle) return;
    this.idle = hide;
    this.host.changed();
  }
}
