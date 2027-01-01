// Keeps the latest value while keys are pressed; hands it over once after a rest.
export class AfterRest<T> {
  value: T | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly done: (value: T) => void,
    private readonly ms = 250,
  ) {}

  hold(value: T): void {
    this.clear();
    this.value = value;
  }

  release(): void {
    if (this.value === null) return;
    this.clear();
    this.timer = setTimeout(() => this.flush(), this.ms);
  }

  flush(): void {
    const v = this.value;
    this.cancel();
    if (v !== null) this.done(v);
  }

  cancel(): void {
    this.clear();
    this.value = null;
  }

  private clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
