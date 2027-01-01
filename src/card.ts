import { html, LitElement, nothing, type PropertyValues } from "lit";
import { cardStyles } from "./card.styles";
import {
  type Camera,
  type CardConfig,
  normalizeConfig,
  normalizeSuspect,
  type Settings,
} from "./config";
import { configForm } from "./config-form";
import { debugLines } from "./debug/readout";
import { EventsController } from "./events/controller";
import type { FrigateEvent } from "./events/parse";
import { type HomeAssistant, isUnavailable } from "./ha";
import { factsChanged, type HassFacts, hassFacts } from "./hass-facts";
import { Stable } from "./keep";
import { LayoutWatcher } from "./layout";
import type { Mode } from "./live/controller";
import { ThumbRefresher } from "./live/stills";
import { LiveView } from "./live/view";
import { Media } from "./media";
import { Playback } from "./playback";
import type { Piece } from "./recordings/pieces";
import { remember, rememberedCamera } from "./storage";
import { vi as t } from "./strings";
import { stubConfig } from "./stub-config";
import "./ui/action-row";
import "./ui/camera-strip";
import type { StripCamera } from "./ui/camera-strip";
import type { LbcDatePicker } from "./ui/date-picker";
import { Fullscreen } from "./ui/fullscreen";
import { IdleController } from "./ui/idle-controller";
import type { LbcTimeline } from "./ui/timeline";
import "./ui/date-picker";
import "./ui/minimap";
import type { LbcDayRow } from "./ui/day-row";
import type { LbcMinimap } from "./ui/minimap";
import "./ui/day-row";
import "./ui/event-filter";
import { trackKeyboardFocus } from "./ui/focus";
import "./ui/photo-dialog";
import type { LbcEventFilter } from "./ui/event-filter";
import "./ui/clip-dialog";
import "./ui/event-list";
import "./ui/timeline";
import { timelineKey } from "./ui/slider-keys";
import { formatStripTime } from "./ui/timeline-math";
import type { LbcVideoControls } from "./ui/video-controls";
import "./ui/video-controls";
import "./ui/debug-readout";
import type { LbcDebugReadout } from "./ui/debug-readout";
import { VERSION } from "./version";
import { ZoomGestures } from "./zoom/gestures";
import type { Zoom } from "./zoom/math";

const NO_HOURS: Map<number, Piece[] | null> = new Map();

export class LookbackCard extends LitElement {
  static override styles = cardStyles;

  static getStubConfig(hass?: HomeAssistant) {
    return stubConfig(hass?.states ?? {});
  }

  static getConfigForm() {
    return configForm();
  }

  private hassNow: HomeAssistant | undefined;
  // The hass facts at the last render that a change caused; see the `hass` setter.
  private hassSeen: HassFacts | null = null;
  private readonly memo = new Stable();

  // Signing reads the newest hass; a render runs only when a fact the card reads changed.
  get hass(): HomeAssistant | undefined {
    return this.hassNow;
  }

  set hass(hass: HomeAssistant | undefined) {
    this.hassNow = hass;
    if (hass === undefined) {
      this.hassSeen = null;
      return;
    }
    const facts = hassFacts(hass, this.watchedEntities());
    if (!factsChanged(this.hassSeen, facts)) return;
    this.hassSeen = facts;
    this.requestUpdate();
  }

  private settings: Settings | null = null;
  private selected = 0;
  private hint = "";
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly live = new LiveView({
    hass: () => this.hass,
    settings: () => this.settings,
    camera: () => this.currentCamera(),
    root: () => this.shadowRoot ?? this,
    nativeFullscreen: () => this.fs.native,
    idleStart: () => {
      this.idleCtl.activity();
      this.idleCtl.start();
    },
    thumbsStart: () => this.thumbs.start(),
    changed: () => this.requestUpdate(),
    hint: (text) => this.setHint(text),
    flash: (text) => this.flashHint(text),
  });
  private readonly thumbs = new ThumbRefresher(
    () => this.hass,
    () => this.settings,
    () => this.requestUpdate(),
  );
  private frame: HTMLElement | null = null;
  // Not named `layout`: Home Assistant sets `layout`, `preview`, `editMode` and `isPanel` on every card.
  private readonly layoutWatch = new LayoutWatcher(this, () => this.shadowRoot);
  private readonly zoom = new ZoomGestures({
    surface: () => this.dom.querySelector<HTMLElement>(".picture"),
    layer: () => this.dom.querySelector<HTMLElement>(".zoom"),
    changed: (view) => {
      this.idleCtl.activity();
      this.dom.querySelector<LbcMinimap>("lbc-minimap")?.show(view);
    },
  });
  private readonly fs = new Fullscreen({
    frame: () => this.frame,
    video: () => this.activeVideo(),
    stillsOnly: () => this.live.stillsOn && this.playback.mode === "live",
    livePaused: () => this.live.paused,
    connected: () => this.isConnected,
    pin: (on) => this.live.setPinned(on),
    changed: () => {
      this.idleCtl.activity();
      this.requestUpdate();
    },
    flash: (text) => this.flashHint(text),
  });
  private readonly idleCtl = new IdleController({
    blocked: () => this.idleBlocked(),
    fullscreen: () => this.fullscreen,
    changed: () => this.requestUpdate(),
  });
  private menuOpen = false;
  private pickerOpen = false;
  private readonly playback = new Playback({
    video: () => this.recVideo(),
    hass: () => this.hass,
    startLive: () => this.live.start(),
    stopLive: () => this.live.stopForRecording(),
    changed: () => this.requestUpdate(),
    clock: () => this.syncClock(),
    liveBehind: () => this.live.bufferBehind(),
    livePaused: () => this.live.paused,
    flash: (text) => this.flashHint(text),
  });
  // Before the first render there is no shadow root yet: queries then find nothing instead of throwing.
  private get dom(): ParentNode {
    return this.shadowRoot ?? this;
  }

  private get fullscreen(): boolean {
    return this.fs.on;
  }

  private get controlsIdle(): boolean {
    return this.idleCtl.idle;
  }

  private get wakePress(): boolean {
    return this.idleCtl.wake;
  }
  private readonly events = new EventsController({
    hass: () => this.hass,
    seek: (at) => this.playback.seek(at),
    goLive: () => this.playback.goLive(),
    changed: () => this.requestUpdate(),
    flash: (text) => this.flashHint(text),
    cameras: () => (this.settings?.cameras ?? []).map((c) => c.camera),
    current: () => this.currentCamera()?.camera ?? "",
    selectCamera: (name) => {
      const i =
        this.settings?.cameras.findIndex((c) => c.camera === name) ?? -1;
      if (i >= 0) this.selectCamera(i);
    },
    recordings: () => ({
      ready: this.playback.store?.ready ?? false,
      min: this.playback.store?.min ?? null,
    }),
  });
  private readonly media = new Media({
    root: () => this.dom,
    activeVideo: () => this.activeVideo(),
    playback: () => this.playback,
    camera: () => this.currentCamera(),
    cameraName: () => {
      const cam = this.currentCamera();
      return cam ? this.nameOf(cam) : "";
    },
    instanceId: () => this.settings?.instanceId ?? "frigate",
    events: () => this.events.events,
    flash: (text) => this.flashHint(text),
  });
  // Alert links in the address are read on connect and on every navigation.
  private readonly onNav = (): void => this.events.nav();
  private stopKeyboardFocus: () => void = () => undefined;
  private readonly onVisibility = (): void => {
    if (document.hidden) {
      this.live.hide();
      this.thumbs.stop();
      this.playback.hide();
      this.events.hide();
      return;
    }
    this.live.show();
    this.thumbs.start();
    this.playback.show();
    this.events.show();
  };

  setConfig(config: CardConfig): void {
    const before = this.settings;
    const prev = this.currentCamera();
    // Keep the camera on screen when the config changes, if it is still listed.
    const current = this.settings?.cameras[this.selected]?.camera;
    this.settings = normalizeConfig(config);
    this.events.setRule(normalizeSuspect(config));
    const wanted = current ?? rememberedCamera();
    this.selected = Math.max(
      0,
      this.settings.cameras.findIndex((c) => c.camera === wanted),
    );
    this.requestUpdate();
    const next = this.currentCamera();
    // Only the stream and the instance restart live; a new entity is read by the still refresh.
    const liveChanged =
      this.live.running &&
      (prev?.camera !== next?.camera ||
        prev?.sub !== next?.sub ||
        before?.instanceId !== this.settings.instanceId);
    const thumbsChanged =
      before !== null &&
      (before.thumbInterval !== this.settings.thumbInterval ||
        JSON.stringify(before.cameras) !==
          JSON.stringify(this.settings.cameras));
    if (thumbsChanged) this.thumbs.stop();
    const camChanged = this.syncPlayback();
    if (liveChanged || camChanged) this.live.restart();
    else if (thumbsChanged && this.live.running) this.thumbs.start();
    this.events.nav();
  }

  getCardSize(): number {
    return 8;
  }

  getGridOptions(): { rows: number; columns: number; min_columns: number } {
    return { rows: 8, columns: 12, min_columns: 6 };
  }

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.onVisibility);
    this.stopKeyboardFocus = trackKeyboardFocus();
    this.fs.connect();
    window.addEventListener("location-changed", this.onNav);
    window.addEventListener("popstate", this.onNav);
    this.events.nav();
    if (!document.hidden) {
      this.playback.show();
      this.events.show();
    }
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.stopKeyboardFocus();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.fs.disconnect();
    window.removeEventListener("location-changed", this.onNav);
    window.removeEventListener("popstate", this.onNav);
    this.thumbs.stop();
    this.idleCtl.stop();
    if (this.hintTimer !== null) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.layoutWatch.disconnect();
    this.playback.hide();
    this.events.hide();
    this.media.closeAll();
    this.live.stop();
    super.disconnectedCallback();
  }

  override firstUpdated(_changed: PropertyValues): void {
    const videos = this.dom.querySelectorAll<HTMLVideoElement>("video.slot");
    const [a, b] = [videos[0], videos[1]];
    if (!a || !b) throw new Error("lookback-card: video slots missing");
    this.live.attach(
      [a, b],
      this.dom.querySelector<HTMLImageElement>("img.still"),
    );
    this.frame = this.dom.querySelector<HTMLElement>(".frame");
    this.zoom.connect();
    const rec = this.recVideo();
    for (const v of [a, b, rec]) {
      v.addEventListener("volumechange", () =>
        this.live.onVolumeChange(v, this.activeVideo()),
      );
      v.addEventListener("webkitbeginfullscreen", () => this.fs.nativeBegin(v));
      v.addEventListener("webkitendfullscreen", () => this.fs.nativeEnd(v));
    }
  }

  // Live starts by itself once the card has its config, hass and video elements.
  override updated(_changed: PropertyValues): void {
    this.syncClock();
    this.layoutWatch.update();
    this.dom
      .querySelector(".picture")
      ?.classList.toggle("quiet", this.controlsIdle);
    if (
      !this.live.running &&
      this.isConnected &&
      this.hass &&
      this.settings &&
      this.playback.mode === "live"
    )
      this.live.start();
  }

  override render() {
    const settings = this.settings;
    const cameras: StripCamera[] = (settings?.cameras ?? []).map((c, i) => ({
      camera: c.camera,
      name: this.nameOf(c),
      thumb: this.thumbs.urls[i],
      offline: this.hass ? isUnavailable(this.hass, c.entity) : false,
    }));
    const player = this.playback.player;
    const rec = this.playback.mode === "rec";
    const ev = this.events;
    // Loading text and the play button share this: never both shown.
    const lv = this.live;
    const loading = player
      ? player.busy
      : !lv.presented && !lv.paused && !lv.waiting;
    const playing = player
      ? !(player.paused || player.busy)
      : !(lv.paused || lv.waiting);
    const live = player
      ? false
      : !(lv.paused || lv.stillsOn || lv.behind || this.playback.aiming);
    const hint = this.hint || (player?.message ?? "");
    const store = this.playback.store;
    const cur = this.currentCamera();
    return html`
      <ha-card
        @click=${this.unlock}
        @pointerdown=${this.onCardPointer}
        @pointermove=${this.onCardPointer}
      >
        <div
          class="frame ${this.fullscreen && this.controlsIdle ? "idle" : ""} ${this.hass?.themes?.darkMode === true ? "dark" : ""}"
        >
          <div class="sticky">
            ${
              cameras.length > 1
                ? html`<lbc-camera-strip
                    .cameras=${this.memo.keep("cameras", cameras)}
                    .selected=${this.selected}
                    ?dark=${this.hass?.themes?.darkMode === true}
                    @camera-select=${this.onCameraSelect}
                  ></lbc-camera-strip>`
                : nothing
            }
            <div class="top">
              <div class="picture" @pointerleave=${this.idleCtl.onStageLeave}>
                <div class="stage ${this.controlsIdle ? "idle" : ""}">
                  <div class="zoom">
                    <video class="slot" muted playsinline></video>
                    <video class="slot" muted playsinline></video>
                    <video
                      class="rec"
                      playsinline
                      .muted=${lv.muted}
                      ?hidden=${!rec}
                    ></video>
                    <img
                      class="still"
                      alt=""
                      hidden
                      @load=${() => lv.onStillLoad()}
                      @error=${() => lv.onStillError()}
                    />
                  </div>
                  <span
                    class="loading"
                    role="status"
                    aria-label=${t.loading}
                    ?hidden=${!loading}
                    >${player ? t.loading : ""}</span
                  >
                  <span class="hint" role="status">${hint}</span>
                  <lbc-video-controls
                    .loading=${loading}
                    .playing=${playing}
                    .live=${live}
                    .skip=${this.playback.skipSeconds}
                    .forward=${rec}
                    .retry=${player !== null && (player.failed || player.stalled)}
                    ?idle=${this.controlsIdle}
                    .cameraName=${cur ? this.nameOf(cur) : ""}
                    .swallowClick=${this.wakePress}
                    ?fullscreen=${this.fullscreen}
                    @play-toggle=${this.onPlayToggle}
                    @live-tap=${this.onLiveTap}
                    @fullscreen-toggle=${() => this.fs.toggle()}
                    @skip-back=${() => this.onSkip(-1)}
                    @skip-forward=${() => this.onSkip(1)}
                    @retry-tap=${this.onRetry}
                  ></lbc-video-controls>
                  <lbc-minimap
                    hidden
                    .source=${this.minimapSource}
                    @pan=${(e: CustomEvent<Zoom>) => this.zoom.set(e.detail)}
                  ></lbc-minimap>
                ${this.debugShown() ? html`<lbc-debug></lbc-debug>` : nothing}
                </div>
                <lbc-timeline
                  .min=${store?.min ?? null}
                  .hours=${store?.hours ?? NO_HOURS}
                  .version=${store?.version ?? 0}
                  .events=${this.memo.keep("marks", ev.marks)}
                  .selected=${ev.selectedKey}
                  ?idle=${this.fullscreen && this.controlsIdle}
                  .live=${!rec}
                  @keydown=${(e: KeyboardEvent) => {
                    if (timelineKey(e.key, e.shiftKey) === null) return;
                    // Inside the key press, so play() keeps the user gesture, as a tap does.
                    this.unlock();
                    this.idleCtl.activity();
                  }}
                  @keyup=${() => this.idleCtl.activity()}
                  @scrub-start=${() => this.playback.scrubStart()}
                  @scrub=${(e: CustomEvent<number>) => this.playback.scrub(e.detail)}
                  @scrub-end=${() => this.playback.scrubEnd()}
                  @seek=${(e: CustomEvent<number>) => this.onSeek(e.detail)}
                ></lbc-timeline>
              </div>
              <lbc-action-row
                .muted=${lv.muted}
                .quality=${lv.quality}
                .mode=${lv.qualityMode}
                ?noSub=${lv.noSub}
                ?recording=${rec}
                ?alert=${ev.alertShown}
                .rate=${this.playback.rate}
                ?overlay=${this.fullscreen}
                ?idle=${this.fullscreen && this.controlsIdle}
                .swallowClick=${this.fullscreen && this.wakePress}
                @sound-toggle=${this.toggleSound}
                @quality-pick=${(e: CustomEvent<Mode>) => lv.setQualityMode(e.detail)}
                @menu-state=${this.onMenuState}
                @rate-cycle=${() => this.playback.cycleRate()}
                @fullscreen-toggle=${() => this.fs.toggle()}
                @photo-tap=${() => this.media.photo()}
                @clip-tap=${() => this.media.clip()}
                @alert-tap=${this.onAlert}
              ></lbc-action-row>
            </div>
          </div>
          <div class="side">
            <div class="daybar">
              <lbc-day-row
                ?hidden=${this.fullscreen}
                .days=${this.memo.keep("days", store?.days() ?? [])}
                .filtered=${ev.filter !== ""}
                @filter-open=${this.onFilterOpen}
                @day-pick=${this.onDayPick}
                @calendar-open=${this.onCalendarOpen}
              ></lbc-day-row>
            </div>
            <lbc-event-list
              ?hidden=${this.fullscreen}
              .events=${this.memo.keep("events", ev.events)}
              .note=${ev.note}
              .listKey=${`${this.selected}:${ev.shownDay}`}
              .selected=${ev.selectedKey}
              .flagged=${this.memo.keep("flagged", ev.flagged)}
              .flagLabel=${ev.flagLabel}
              .follow=${rec}
              .image=${ev.image}
              @event-pick=${(e: CustomEvent<FrigateEvent>) => this.onEventPick(e.detail)}
            ></lbc-event-list>
          </div>
          <div class="dialogs">
            <lbc-date-picker
              @day-pick=${this.onDayPick}
              @picker-state=${this.onPickerState}
            ></lbc-date-picker>
            <lbc-event-filter
              @filter-change=${(e: CustomEvent<string>) => this.events.setFilter(e.detail)}
              @picker-state=${this.onPickerState}
            ></lbc-event-filter>
            <lbc-photo-dialog
              @dialog-state=${this.onPickerState}
            ></lbc-photo-dialog>
            <lbc-clip-dialog
              .marks=${this.memo.keep("marks", ev.marks)}
              @dialog-state=${this.onPickerState}
              @clip-close=${(e: CustomEvent<string>) => this.media.clipClosed(e.detail)}
            ></lbc-clip-dialog>
          </div>
        </div>
      </ha-card>
    `;
  }

  private watchedEntities(): string[] {
    return (this.settings?.cameras ?? []).map((c) => c.entity);
  }

  // A stable reference: the minimap calls it when it needs the source, so it reads the current state.
  private readonly minimapSource = ():
    | HTMLVideoElement
    | HTMLImageElement
    | null => {
    if (this.live.stillsOn && this.playback.mode !== "rec")
      return this.dom.querySelector<HTMLImageElement>("img.still");
    return this.activeVideo();
  };

  private nameOf(c: Camera): string {
    return (
      c.name ??
      this.hass?.states[c.entity]?.attributes.friendly_name ??
      c.camera
    );
  }

  private currentCamera(): Camera | undefined {
    return this.settings?.cameras[this.selected];
  }

  private toggleSound(): void {
    this.live.toggleSound(this.activeVideo());
  }

  // Only the picture wakes the controls outside fullscreen; the list, day row and action row do not.
  private readonly onCardPointer = (e: PointerEvent): void => {
    const onPicture = e
      .composedPath()
      .some((el) => el instanceof Element && el.classList.contains("picture"));
    if (this.fullscreen || onPicture) {
      this.idleCtl.onPointer(e);
      return;
    }
    // A press elsewhere ends a wake press that began on the picture, so no later click is swallowed.
    if (e.type === "pointerdown") this.idleCtl.clearWake();
  };

  // Runs first in every tap on the card, before any await, so the play calls keep the gesture.
  // A tap ends a refused-play wait.
  private unlock(): void {
    this.idleCtl.clearWake();
    this.live.tap();
    if (this.playback.mode === "live")
      void this.recVideo()
        .play()
        .catch(() => undefined);
  }

  private onPlayToggle(): void {
    if (this.playback.mode === "rec") {
      this.playback.togglePlay();
      return;
    }
    this.live.togglePlay();
  }

  private onLiveTap(): void {
    this.events.clearPick();
    if (this.playback.mode === "rec") {
      this.timelineEl()?.glideTo(Date.now() / 1000);
      this.playback.goLive();
      return;
    }
    this.live.liveTap();
  }

  private onMenuState(e: CustomEvent<boolean>): void {
    this.menuOpen = e.detail;
  }

  private setHint(text: string): void {
    this.hint = text;
    this.requestUpdate();
  }

  private flashHint(text: string): void {
    this.setHint(text);
    if (this.hintTimer !== null) clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (this.hint === text) this.setHint("");
    }, 2500);
  }

  private onCameraSelect(e: CustomEvent<number>): void {
    if (e.detail === this.selected) {
      // The camera on screen goes to live from a recording or a coasting timeline, as the live control does.
      if (this.playback.mode === "rec" || this.timelineEl()?.coasting)
        this.onLiveTap();
      return;
    }
    this.selectCamera(e.detail);
  }

  private selectCamera(index: number): void {
    const cam = this.settings?.cameras[index];
    if (!cam || index === this.selected) return;
    this.selected = index;
    remember(cam.camera);
    this.media.closeAll();
    this.syncPlayback();
    this.live.restart();
    this.requestUpdate();
  }

  // Keeps the playback on the selected camera. True when the camera changed.
  private syncPlayback(): boolean {
    const cam = this.currentCamera();
    if (!this.settings || !cam) return false;
    this.events.setCamera(this.settings.instanceId, cam.camera);
    const changed = this.playback.setCamera(this.settings.instanceId, cam);
    if (changed && this.hasUpdated) this.zoom.reset();
    return changed;
  }

  private recVideo(): HTMLVideoElement {
    const v = this.dom.querySelector<HTMLVideoElement>("video.rec");
    if (!v) throw new Error("lookback-card: recording video missing");
    return v;
  }

  // The video on screen: a slot in live, the recording video otherwise.
  private activeVideo(): HTMLVideoElement {
    return this.playback.mode === "rec"
      ? this.recVideo()
      : this.live.visibleVideo();
  }

  private timelineEl(): LbcTimeline | null {
    return this.dom.querySelector<LbcTimeline>("lbc-timeline");
  }

  private idleBlocked(): boolean {
    if (this.pickerOpen) return true;
    const player = this.playback.player;
    if (player)
      return (
        player.paused || player.busy || this.menuOpen || this.playback.dragging
      );
    return this.live.paused || this.live.waiting || this.menuOpen;
  }

  // Runs on every tick and after each render: only the clock-bound parts are set, not the card.
  private syncClock(): void {
    this.layoutWatch.check();
    const time = this.playback.time;
    this.events.follow(this.playback.playTime, this.playback.mode === "live");
    const tl = this.timelineEl();
    if (tl) {
      tl.time = time;
      tl.bandDelay = this.playback.bandDelay();
      tl.clockTick();
    }
    const vc = this.dom.querySelector<LbcVideoControls>("lbc-video-controls");
    if (vc) vc.timeLabel = time > 0 ? formatStripTime(time) : "";
    const day = this.dom.querySelector<LbcDayRow>("lbc-day-row");
    if (day) day.day = this.events.shownDay;
    const dbg = this.dom.querySelector<LbcDebugReadout>("lbc-debug");
    if (dbg) dbg.lines = this.readout(time);
  }

  // Readout shows with `debug: true` or with `lbc-debug` in the page address.
  private debugShown(): boolean {
    return (
      this.settings?.debug === true ||
      new URLSearchParams(window.location.search).has("lbc-debug")
    );
  }

  // Timing values for the readout; only built while it shows.
  private readout(time: number): string[] {
    const rec = this.playback.mode === "rec";
    const live = this.live.debugStats();
    const p = this.playback.player?.debugInfo();
    return debugLines({
      mode: rec ? "rec" : "live",
      engine: rec ? "hls" : this.live.stillsOn ? "still" : "mse",
      now: Date.now() / 1000,
      label: time,
      floor: rec ? null : (live?.floor ?? null),
      ahead: rec ? (p?.ahead ?? null) : (live?.ahead ?? null),
      lag: rec ? null : (live?.lag ?? null),
      target: rec ? null : (live?.target ?? null),
      rate: rec ? null : (live?.rate ?? null),
      wanted: p?.wanted ?? null,
      currentTime: p?.currentTime ?? null,
      mediaTime: p?.mediaTime ?? null,
      startBefore: p?.startBefore ?? null,
      startAfter: p?.startAfter ?? null,
      lengthDiff: p?.lengthDiff ?? null,
      reseeks: p?.reseeks ?? null,
    }).concat(this.layoutWatch.debugLines());
  }

  private onSkip(dir: -1 | 1): void {
    this.unlock();
    this.events.clearPick();
    this.playback.skip(dir);
  }

  private onRetry(): void {
    this.unlock();
    this.playback.retry();
  }

  private onCalendarOpen(): void {
    const picker = this.dom.querySelector<LbcDatePicker>("lbc-date-picker");
    picker?.open(this.playback.store?.days() ?? [], this.events.shownDay);
  }

  private onDayPick(e: CustomEvent<number>): void {
    this.events.pickDay(e.detail);
    this.playback.pickDay(e.detail);
  }

  private onFilterOpen(): void {
    const filter = this.dom.querySelector<LbcEventFilter>("lbc-event-filter");
    filter?.open(this.events.names, this.events.filter);
  }

  private onPickerState(e: CustomEvent<boolean>): void {
    this.pickerOpen = e.detail;
  }

  private onAlert(): void {
    this.unlock();
    this.events.alertNow();
  }

  // A pick above the viewport brings the card to its top, as the old card did.
  private onEventPick(e: FrigateEvent): void {
    this.unlock();
    this.events.pick(e);
    const picture = this.renderRoot.querySelector(".picture");
    if (picture && picture.getBoundingClientRect().top < 0)
      this.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  private onSeek(at: number): void {
    this.unlock();
    this.events.clearPick();
    this.playback.seek(at);
  }
}

if (!customElements.get("lookback-card")) {
  customElements.define("lookback-card", LookbackCard);
  const w = window as Window & { customCards?: object[] };
  w.customCards ??= [];
  w.customCards.push({
    type: "lookback-card",
    name: "Lookback Card",
    description: t.cardDescription,
    preview: false,
  });
  console.info(`lookback-card ${VERSION}`);
}
