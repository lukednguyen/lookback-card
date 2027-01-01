// Measures the stacked heights that the sticky and grid rules in card.styles.ts read.
// Writes happen in one animation frame, so a resize never changes the layout inside the observer.
export class LayoutWatcher {
  private readonly host: HTMLElement;
  private readonly root: () => ShadowRoot | null;
  private ro: ResizeObserver | null = null;
  private observed: Element[] = [];
  private frameId: number | null = null;
  private probe: HTMLElement | null = null;
  private listening = false;
  private checkedAt = 0;
  // A room changed below the top would shift the list under the reader, so it waits for scrollY <= 0.
  private roomKnown = false;
  private wasFullscreen = false;

  constructor(host: HTMLElement, root: () => ShadowRoot | null) {
    this.host = host;
    this.root = root;
  }

  update(): void {
    if (typeof ResizeObserver !== "undefined") {
      this.ro ??= new ResizeObserver(() => this.schedule());
      const next: Element[] = [this.host, ...this.targets()];
      const same =
        next.length === this.observed.length &&
        next.every((el, i) => el === this.observed[i]);
      if (!same) {
        for (const el of this.observed) this.ro.unobserve(el);
        for (const el of next) this.ro.observe(el);
        this.observed = next;
      }
    }
    if (!this.listening) this.listen();
    this.schedule();
  }

  disconnect(): void {
    this.ro?.disconnect();
    this.ro = null;
    this.observed = [];
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
    if (this.listening) this.unlisten();
    this.probe?.remove();
    this.probe = null;
    this.roomKnown = false;
  }

  // Page-level changes that resize nothing observed: the card's place moves with them.
  private listen(): void {
    this.listening = true;
    window.addEventListener("resize", this.onChange);
    window.addEventListener("orientationchange", this.onChange);
    window.addEventListener("pageshow", this.onChange);
    window.addEventListener("scroll", this.onScroll, { passive: true });
    document.addEventListener("visibilitychange", this.onChange);
    window.visualViewport?.addEventListener("resize", this.onChange);
  }

  private unlisten(): void {
    this.listening = false;
    window.removeEventListener("resize", this.onChange);
    window.removeEventListener("orientationchange", this.onChange);
    window.removeEventListener("pageshow", this.onChange);
    window.removeEventListener("scroll", this.onScroll);
    document.removeEventListener("visibilitychange", this.onChange);
    window.visualViewport?.removeEventListener("resize", this.onChange);
  }

  private readonly onChange = (): void => this.schedule();

  private readonly onScroll = (): void => {
    if (window.scrollY <= 0) this.schedule();
  };

  private schedule(): void {
    if (this.frameId !== null) return;
    this.frameId = requestAnimationFrame(() => {
      this.frameId = null;
      this.apply();
    });
  }

  private targets(): Element[] {
    const root = this.root();
    if (!root) return [];
    return [
      ...root.querySelectorAll("lbc-camera-strip, .top, .daybar, .stage"),
    ];
  }

  // Height in px of a CSS length expression, measured in the frame so it sees the frame's variables.
  private px(frame: HTMLElement, expr: string): number {
    this.probe ??= this.makeProbe(frame);
    this.probe.style.height = expr;
    return this.probe.getBoundingClientRect().height;
  }

  private makeProbe(frame: HTMLElement): HTMLElement {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText =
      "position:absolute;top:0;left:0;width:0;visibility:hidden;pointer-events:none;";
    frame.appendChild(el);
    return el;
  }

  // The card's place in the page, without the room it adds itself.
  private place(): number {
    return this.host.getBoundingClientRect().top + window.scrollY;
  }

  // Room the card needs now: the gap between its place and the sticky line, when it sits above it.
  private roomFor(top0: number, place: number): number {
    return place < top0 ? top0 - place : 0;
  }

  // Called on the card's clock tick: a light read once a second, a full apply only when the room is stale.
  check(): void {
    const now = Date.now();
    if (now - this.checkedAt < 1000) return;
    this.checkedAt = now;
    const frame = this.root()?.querySelector<HTMLElement>(".frame");
    if (!frame || frame.matches(":fullscreen")) return;
    const top0 = this.px(frame, "var(--top0)");
    const cur = parseFloat(this.host.style.getPropertyValue("--room")) || 0;
    if (Math.abs(this.roomFor(top0, this.place()) - cur) >= 1) this.schedule();
  }

  // Applies at once when `now`, the first room after connect, or when the page is at the top; else waits.
  private setRoom(px: number, now = false): void {
    const cur = parseFloat(this.host.style.getPropertyValue("--room")) || 0;
    if (Math.abs(px - cur) < 1) return;
    if (!now && this.roomKnown && window.scrollY > 0) return;
    this.roomKnown = true;
    this.host.style.setProperty("--room", `${px}px`);
  }

  private apply(): void {
    const root = this.root();
    const frame = root?.querySelector<HTMLElement>(".frame");
    if (!root || !frame) return;
    if (frame.matches(":fullscreen")) {
      this.setRoom(0, true);
      this.wasFullscreen = true;
      return;
    }
    const restore = this.wasFullscreen;
    this.wasFullscreen = false;
    const short = window.matchMedia?.("(max-height: 499px)").matches ?? false;
    const height = (sel: string): number =>
      root.querySelector<HTMLElement>(sel)?.offsetHeight ?? 0;
    const top = height(".top");
    const set = (name: string, px: number): void => {
      const value = `${px}px`;
      if (frame.style.getPropertyValue(name) !== value)
        frame.style.setProperty(name, value);
    };
    set("--pk", short ? 0 : height("lbc-camera-strip"));
    set("--th", top);
    set("--sk", height(".daybar"));
    set("--ct", Math.max(0, top - height(".stage")));
    const top0 = this.px(frame, "var(--top0)");
    const place = this.place();
    this.setRoom(this.roomFor(top0, place), restore);
    const hr = this.host.getBoundingClientRect();
    const pr = this.host.parentElement?.getBoundingClientRect();
    const full =
      !!pr &&
      Math.abs(hr.left - pr.left) <= 1 &&
      Math.abs(hr.right - pr.right) <= 1;
    if (this.host.hasAttribute("fw") !== full)
      this.host.toggleAttribute("fw", full);
  }

  // Lines for the lbc-debug readout; measured on each call, so only built while the readout shows.
  debugLines(): string[] {
    const root = this.root();
    const frame = root?.querySelector<HTMLElement>(".frame");
    const list = root?.querySelector<HTMLElement>("lbc-event-list");
    if (!root || !frame || !list) return [];
    const r = (n: number): number => Math.round(n * 10) / 10;
    const vv = window.visualViewport;
    const listLine = this.px(
      frame,
      getComputedStyle(list).getPropertyValue("--list-top") || "0px",
    );
    return [
      `sy ${r(window.scrollY)}`,
      `doc ${document.documentElement.scrollHeight} win ${window.innerHeight}`,
      `vv off ${vv?.offsetTop ?? "-"} pt ${vv?.pageTop ?? "-"} h ${vv?.height ?? "-"}`,
      `place ${r(this.place())} top0 ${r(this.px(frame, "var(--top0)"))}`,
      `hdr ${r(this.px(frame, "var(--header-height, 56px)"))} safe ${r(this.px(frame, "var(--safe-area-inset-top, env(safe-area-inset-top, 0px))"))}`,
      `pk ${frame.style.getPropertyValue("--pk") || "-"} th ${frame.style.getPropertyValue("--th") || "-"}`,
      `sk ${frame.style.getPropertyValue("--sk") || "-"} room ${this.host.style.getPropertyValue("--room") || "0px"}`,
      `list ${r(list.getBoundingClientRect().top - listLine)}`,
    ];
  }
}
