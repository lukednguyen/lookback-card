export interface SliderValues {
  min: number;
  max: number;
  now: number;
  text: string;
}

// Writes a slider's ARIA values at most once a second; a held back write follows later.
export class SliderText {
  private at = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private next: [Element, SliderValues] | null = null;

  write(el: Element, v: SliderValues, immediately = false): void {
    this.next = [el, v];
    const wait = immediately ? 0 : this.at + 1000 - Date.now();
    if (wait <= 0) this.flush();
    else this.timer ??= setTimeout(() => this.flush(), wait);
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.next = null;
  }

  private flush(): void {
    const n = this.next;
    this.stop();
    if (!n) return;
    const [el, v] = n;
    this.at = Date.now();
    el.setAttribute("aria-valuemin", String(Math.floor(v.min)));
    el.setAttribute("aria-valuemax", String(Math.floor(v.max)));
    el.setAttribute("aria-valuenow", String(Math.floor(v.now)));
    el.setAttribute("aria-valuetext", v.text);
  }
}
