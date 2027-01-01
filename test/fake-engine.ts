import type { ControllerDeps, Note } from "../src/live/controller";
import type {
  EngineEvent,
  EngineStats,
  LiveEngine,
  Quality,
  Slot,
} from "../src/live/engine";

export class FakeEngine implements LiveEngine {
  readonly video = {} as HTMLVideoElement;
  stopped = false;
  flowing = true;
  bytes = 0;
  private listeners = new Set<(e: EngineEvent) => void>();

  connect(url: () => Promise<string>): void {
    void url();
  }

  async stats(): Promise<EngineStats> {
    if (this.flowing) this.bytes += 1000;
    return { bytes: this.bytes };
  }

  stop(): void {
    this.stopped = true;
    this.listeners.clear();
  }

  on(listener: (e: EngineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(e: EngineEvent): void {
    for (const l of [...this.listeners]) l(e);
  }
}

export interface Harness {
  deps: ControllerDeps;
  engines: { slot: Slot; engine: FakeEngine }[];
  shown: Slot[];
  stills: boolean[];
  notes: Note[];
  urlQualities: Quality[];
  qualities: [Quality, boolean][];
  switchFailed: Quality[];
  engine(index: number): FakeEngine;
}

export function makeHarness(): Harness {
  const engines: Harness["engines"] = [];
  const shown: Slot[] = [];
  const stills: boolean[] = [];
  const notes: Note[] = [];
  const urlQualities: Quality[] = [];
  const qualities: [Quality, boolean][] = [];
  const switchFailed: Quality[] = [];
  const deps: ControllerDeps = {
    createEngine: (slot) => {
      const engine = new FakeEngine();
      engines.push({ slot, engine });
      return engine;
    },
    urlFor: (quality) => {
      urlQualities.push(quality);
      return () => Promise.resolve(`wss://fake/${quality}`);
    },
    showSlot: (slot) => shown.push(slot),
    showStill: (on) => stills.push(on),
    onNote: (note) => notes.push(note),
    onQuality: (current, noSub) => qualities.push([current, noSub]),
    onSwitchFailed: (quality) => switchFailed.push(quality),
  };
  return {
    deps,
    engines,
    shown,
    stills,
    notes,
    urlQualities,
    qualities,
    switchFailed,
    engine(index: number): FakeEngine {
      const found = engines[index];
      if (!found) throw new Error(`no engine ${index}`);
      return found.engine;
    },
  };
}
