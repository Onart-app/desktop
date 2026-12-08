import { INSTALL_STEP_IDS } from '@onart/contracts';

import { fakeSettingsStudio } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type {
  EngineStatus,
  EnvironmentStatus,
  HardwareFacts,
  HardwareSummary,
  InstallBytes,
} from '@onart/contracts';

const LOCK = 'a'.repeat(64);

/** A card that says nothing (tier `good`): the hardware of a studio whose test does not care. */
const GOOD_CARD: HardwareSummary = {
  build: 'cu130',
  tier: 'good',
  budgetMb: 24_576,
  device: { vendor: 'nvidia', name: 'GeForce RTX 3090' },
  warnings: [],
};

/** A failure `environment.install | sync` answers with, in the shape of the typed client's error. */
export interface FakeStartError {
  /** The studio's code; left out, the call fails as a network failure would (no code). */
  code?: string;
  message?: string;
  /** The error's `data`: for `INVALID_INPUT`, `{ problems: [...] }`. */
  data?: unknown;
}

/** A studio that also answers `environment.*` and `system.stopEngine`, for tests of the «Оточення» section. */
export interface EnvironmentStudio extends SettingsStudio {
  /** What `environment.status` answers now; change it with the helpers below so the event follows. */
  environment: EnvironmentStatus;
  /** Every call to `environment.install | sync | cancel` and `system.stopEngine`, in order (`install`, `sync`, `cancel`, `stopEngine`). */
  calls: string[];
  /** Sends `environment.status` for `status` and makes it the answer. */
  setEnvironment: (status: EnvironmentStatus) => void;
  /** The installer reaches step `index` (1-based) of the ten, with an optional note and uv summary. */
  step: (index: number, extra?: StepExtra) => void;
  /** The install ends well: `installed` with this ComfyUI tag. */
  finish: (version?: string) => void;
  /** The install dies in step `index` (1-based) with this reason: `failed`. */
  fail: (index: number, reason?: string) => void;
  /** The next `install` / `sync` is refused with this error (once). */
  refuseNext: (error: FakeStartError) => void;
  /** Makes `environment.status` fail as a call (the studio does not answer) until `false`. */
  failStatus: (fail: boolean) => void;
  /** Changes the queue in `system.status` and sends `queue.status`. */
  setQueue: (
    patch: Partial<{ running: string | null; queued: number; waitingGpu: number }>,
  ) => void;
  /** Changes the engine in `system.status` and sends `engine.status`. */
  setEngine: (patch: Partial<EngineStatus>) => void;
  /** What `system.hardware` answers (and `system.status.hardware` carries): a good NVIDIA card until a test sets another. */
  hardware: HardwareSummary;
  /** Sets the hardware summary the studio reads next. */
  setHardware: (summary: HardwareSummary) => void;
  /** What `system.hardware` answers as the PC's facts (the drives' free room among them); none until a test gives them. */
  facts: HardwareFacts | null;
  /** How many times `system.hardware` was called with `refresh`. */
  hardwareReads: number;
  /** The value of every `settings.set` that names `engine.local`, in order; each one is stored and sent as `settings.changed`. */
  localSets: boolean[];
}

/** What a step event may carry besides its place: a note, uv's summary and the bytes of the whole install. */
interface StepExtra {
  note?: string;
  uv?: { phase: string; count: number };
  bytes?: InstallBytes;
}

const installing = (index: number, extra: StepExtra = {}) =>
  ({
    state: 'installing',
    step: INSTALL_STEP_IDS[index - 1] ?? 'preflight',
    index,
    total: INSTALL_STEP_IDS.length,
    label: `heading of step ${String(index)}`,
    ...extra,
  }) as const;

/** What the fake keeps besides what the tests read: the refusal waiting, the status failure, and the state a cancel goes back to. */
interface Inner {
  refusal: FakeStartError | null;
  statusFails: boolean;
  before: EnvironmentStatus;
}

/** Grafts `environment.*` and `system.stopEngine` onto the studio's client. */
function graftClient(
  feed: SettingsStudio['gallery']['studio'],
  studio: EnvironmentStudio,
  inner: Inner,
): void {
  const start = (kind: 'install' | 'sync') => {
    studio.calls.push(kind);
    if (inner.refusal !== null) {
      const { code, message = 'refused', data } = inner.refusal;
      inner.refusal = null;
      return Promise.reject(
        code === undefined ? new Error(message) : Object.assign(new Error(message), { code, data }),
      );
    }
    inner.before = studio.environment;
    studio.setEnvironment(installing(1));
    return Promise.resolve(structuredClone(studio.environment));
  };
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    environment: {
      ...client.environment,
      status: () =>
        inner.statusFails
          ? Promise.reject(new Error('studio unreachable'))
          : Promise.resolve(structuredClone(studio.environment)),
      install: () => start('install'),
      sync: () => start('sync'),
      cancel: () => {
        studio.calls.push('cancel');
        if (studio.environment.state === 'installing') {
          studio.setEnvironment(inner.before);
        }
        return Promise.resolve(structuredClone(studio.environment));
      },
    },
    settings: {
      ...client.settings,
      set: ({ engine }: { engine?: { local?: boolean } }) => {
        if (engine?.local !== undefined) {
          studio.localSets.push(engine.local);
          studio.settings = {
            ...studio.settings,
            engine: {
              flags: [],
              pending: false,
              dropped: [],
              ...studio.settings.engine,
              local: engine.local,
            },
          };
          feed.emit({
            id: 9000 + studio.localSets.length,
            type: 'settings.changed',
            at: '2026-11-29T10:00:00.000Z',
            data: structuredClone(studio.settings),
          });
        }
        return Promise.resolve(structuredClone(studio.settings));
      },
    },
    system: {
      ...client.system,
      hardware: (input?: { refresh?: boolean }) => {
        studio.hardwareReads += input?.refresh === true ? 1 : 0;
        return Promise.resolve({
          ...structuredClone(studio.hardware),
          facts: structuredClone(studio.facts),
          models: [],
        });
      },
      stopEngine: () => {
        studio.calls.push('stopEngine');
        studio.setEngine({ state: 'stopped' });
        return Promise.resolve({ stopped: [] });
      },
    },
  } as unknown as StudioClient;
}

/**
 * `fakeSettingsStudio` plus the environment procedures. `install` and `sync` answer `installing` (step 1)
 * and send the event like the studio; the test drives the rest (`step`, `finish`, `fail`). `cancel` goes back
 * to what was on disk: `not-installed` after an install, `needs-sync` after a sync. `system.stopEngine` stops
 * the fake engine and sends `engine.status`. The engine starts stopped: a studio with nothing installed has no
 * engine process (a test starts one with `setEngine`).
 */
export function fakeEnvironmentStudio(
  initial: EnvironmentStatus = { state: 'not-installed' },
): EnvironmentStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  const inner: Inner = { refusal: null, statusFails: false, before: initial };
  let eventId = 300;
  feed.status = { ...feed.status, engine: { ...feed.status.engine, state: 'stopped' } };
  const send = (type: string, data: unknown): void => {
    eventId += 1;
    feed.emit({ id: eventId, type, at: '2026-10-17T10:00:00.000Z', data });
  };
  const studio: EnvironmentStudio = {
    ...base,
    environment: initial,
    calls: [],
    setEnvironment: (status) => {
      // the studio adds what it read of llama.cpp and the downloads' weights to every status it sends: a status that names none keeps them
      const { llama, download } = studio.environment;
      const next: EnvironmentStatus = {
        ...(llama === undefined ? {} : { llama }),
        ...(download === undefined ? {} : { download }),
        ...status,
      };
      studio.environment = next;
      send('environment.status', next);
    },
    step: (index, extra) => {
      studio.setEnvironment(installing(index, extra));
    },
    finish: (version = 'v0.40.0') => {
      studio.setEnvironment({ state: 'installed', version, lock: LOCK });
    },
    fail: (index, reason = 'uv pip sync failed, exit code 2') => {
      const step = INSTALL_STEP_IDS[index - 1] ?? 'preflight';
      studio.setEnvironment({ state: 'failed', reason, step });
    },
    refuseNext: (error) => {
      inner.refusal = error;
    },
    failStatus: (fail) => {
      inner.statusFails = fail;
    },
    setQueue: (patch) => {
      const queue = { ...feed.status.queue, ...patch } as typeof feed.status.queue;
      feed.status = { ...feed.status, queue };
      send('queue.status', queue);
    },
    setEngine: (patch) => {
      feed.status = { ...feed.status, engine: { ...feed.status.engine, ...patch } };
      send('engine.status', feed.status.engine);
    },
    hardware: GOOD_CARD,
    setHardware: (summary) => {
      studio.hardware = summary;
      feed.status = { ...feed.status, hardware: summary };
    },
    facts: null,
    hardwareReads: 0,
    localSets: [],
  };
  // `settings` is a plain field the spread copied: keep reads and writes on one object
  Object.defineProperty(studio, 'settings', {
    get: () => base.settings,
    set: (value: typeof base.settings) => {
      base.settings = value;
    },
    enumerable: true,
  });
  graftClient(feed, studio, inner);
  return studio;
}
