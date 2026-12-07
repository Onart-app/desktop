import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { AppError, heldKindOf, MemoryPartKeySchema } from '@onart/contracts';

import { POSTPROCESS_MODELS } from '../comfy/postprocess-models.ts';
import { parseStubPayload } from './stub-payload.ts';

import type { EngineMemory, EnginePart, EnginePlace } from '../comfy/held-graph.ts';
import type { EngineJob, EnginePostJob, MemoryPartKey, MemoryRole } from '@onart/contracts';

/**
 * What the stub's memory registry does with the parts it holds: the stub has no GPU, so a held part is a
 * record. The knobs are for the test world and the tests: a slow load, parts that start out of memory, a failing load.
 */
export interface StubMemoryOptions {
  /** How long each load takes (default 0: the load still yields). */
  readonly loadMs?: number;
  /**
   * Parts start out of memory: a job whose part is not held is refused `not-loaded` until a `hold` (default false: a job
   * holds the part it needs, as the ComfyUI engine's first run would).
   */
  readonly startAbsent?: boolean;
  /** Picks a failure for loading `key` (an OOM), or undefined to load it. */
  readonly failLoad?: (key: MemoryPartKey) => AppError | undefined;
  /**
   * Loading `key` crashes the engine: every part leaves memory, the engine's `onCrash` runs (it stops), and the load fails
   * `ENGINE_UNAVAILABLE`. Picks the crash of L7 (every part `absent`, cause `engine-exit`) in the test world.
   */
  readonly crashLoad?: (key: MemoryPartKey) => boolean;
}

/**
 * The size every stub part reports. The stub manifest (`adapters/stub/manifest.json`) names no files or sizes, so the
 * figure is fixed at 1 GiB (no manifest size to take).
 */
const STUB_PART_BYTES = 1024 ** 3;

/** One part the stub holds, and where it sits. */
interface Held {
  readonly part: EnginePart;
  place: EnginePlace;
}

/** The registry the stub engine owns: held parts by key. */
export interface StubMemory {
  /**
   * Makes a part the stub has not seen before held in RAM, as a model's parts are by default (no load, no delay), unless
   * `startAbsent`. A part seen once is not held again: a release or a stop sticks until the next load.
   */
  register(parts: readonly EnginePart[]): void;
  /** Makes the job's parts held: a part already held is left alone; an absent one is loaded, or refused with `startAbsent`. */
  admit(parts: readonly EnginePart[], signal: AbortSignal): Promise<void>;
  /** Loads each part not held yet, to `place`; a held part is moved up to VRAM when `place` is `vram`; stops at `signal`. */
  hold(parts: readonly EnginePart[], place: EnginePlace, signal: AbortSignal): Promise<void>;
  /** Moves the held parts among `keys` to RAM; they stay held. */
  offload(keys: readonly MemoryPartKey[]): void;
  /** Drops the parts among `keys`. */
  release(keys: readonly MemoryPartKey[]): void;
  /** What is held now, as `GET /onart/memory` would report it. */
  memory(): EngineMemory;
  /** Drops every part (the engine stopped). */
  clear(): void;
}

const cancelled = (): AppError => new AppError('CANCELLED', 'the job was cancelled');

/** Waits `ms`; an abort ends the wait at once as `CANCELLED`. */
const wait = async (ms: number, signal: AbortSignal): Promise<void> => {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    throw cancelled();
  }
};

/** The one part a stub job needs: its model, as a diffusion part with a key from the model's name. */
export const stubPartsOf = (job: EngineJob): EnginePart[] => {
  const { model } = parseStubPayload(job.payload);
  const hash = createHash('sha1').update(`stub:${model}`).digest('hex');
  return [
    {
      key: MemoryPartKeySchema.parse(`diffusion:${hash.slice(0, 16)}`),
      role: 'diffusion',
      class: 'UNETLoader',
      file: model,
    },
  ];
};

/**
 * The part a stub post-processing job needs: the upscaler of `upscale-2048` and `upscale` (one part), the cut-out of
 * `cutout`, the restorer of `restore` (an upscaler-role part: the same loader), keyed like the stub's generation parts (the same `<role>:<16 hex>` shape, from the procedure's name and the helper
 * model it runs, so another pick is another part).
 */
export const stubPostPartsOf = (job: EnginePostJob): EnginePart[] => {
  const held = heldKindOf(job.kind);
  const role: MemoryRole = held === 'cutout' ? 'cutout' : 'upscaler';
  // the default model of the kind is the part a job without a helper names too
  const picked =
    job.helper?.file === POSTPROCESS_MODELS.find((row) => row.kind === held)?.file
      ? undefined
      : job.helper;
  const hash = createHash('sha1')
    .update(`stub:${held}${picked === undefined ? '' : `:${picked.file}`}`)
    .digest('hex');
  const cutoutClass = (): string => {
    switch (picked?.runner) {
      case 'birefnet':
        return 'LoadBackgroundRemovalModel';
      case 'nobg':
        return 'OnartNobgCutout';
      default:
        return 'OnartCutout';
    }
  };
  return [
    {
      key: MemoryPartKeySchema.parse(`${role}:${hash.slice(0, 16)}`),
      role,
      class: held === 'cutout' ? cutoutClass() : 'UpscaleModelLoader',
      file: picked?.file ?? `stub-${held}`,
    },
  ];
};

/**
 * What `GET /onart/memory` would report for parts held as `entries` say, each `partBytes` big: a part is its
 * whole size wherever it sits (`vramBytes` in VRAM, none at rest in RAM), and what the
 * allocator reserves is what the parts hold in VRAM, as the real engine's does.
 */
const heldReportOf = (
  entries: readonly { readonly part: EnginePart; readonly place: EnginePlace }[],
  partBytes: number,
): EngineMemory => {
  const vramBytes = entries.reduce(
    (total, { place }) => total + (place === 'vram' ? partBytes : 0),
    0,
  );
  return {
    held: entries.map(({ part, place }) => ({
      key: part.key,
      class: part.class,
      sizeBytes: partBytes,
      vramBytes: place === 'vram' ? partBytes : 0,
    })),
    untracked: [],
    reservedBytes: vramBytes,
    allocatedBytes: vramBytes,
  };
};

/**
 * The stub's memory registry: held parts in a map, loads that take `loadMs`, and the failures `failLoad`
 * picks. `onCrash` runs when `crashLoad` picks a load: the engine that held the parts is gone.
 */
export const makeStubMemory = (options: StubMemoryOptions, onCrash?: () => void): StubMemory => {
  const held = new Map<MemoryPartKey, Held>();
  const seen = new Set<MemoryPartKey>();
  const load = async (part: EnginePart, place: EnginePlace, signal: AbortSignal): Promise<void> => {
    if (options.crashLoad?.(part.key) === true) {
      held.clear();
      onCrash?.();
      throw new AppError('ENGINE_UNAVAILABLE', 'the stub engine crashed while it loaded a part');
    }
    const failure = options.failLoad?.(part.key);
    if (failure !== undefined) {
      throw failure;
    }
    await wait(options.loadMs ?? 0, signal);
    held.set(part.key, { part, place });
  };
  return {
    register: (parts) => {
      for (const part of parts.filter((one) => !seen.has(one.key))) {
        seen.add(part.key);
        if (options.startAbsent !== true) held.set(part.key, { part, place: 'ram' });
      }
    },
    admit: async (parts, signal) => {
      for (const part of parts) {
        if (held.has(part.key)) {
          continue;
        }
        if (options.startAbsent === true) {
          throw new AppError('ENGINE_FAILED', `the stub part ${part.key} is not in memory`, {
            details: { kind: 'not-loaded', node: 'load' },
          });
        }
        await load(part, 'vram', signal);
      }
    },
    hold: async (parts, place, signal) => {
      for (const part of parts) {
        if (signal.aborted) {
          throw cancelled();
        }
        const entry = held.get(part.key);
        if (entry === undefined) {
          await load(part, place, signal);
        } else if (place === 'vram') {
          entry.place = 'vram'; // a held part is moved up, never built twice
        }
      }
    },
    offload: (keys) => {
      for (const key of keys) {
        const entry = held.get(key);
        if (entry !== undefined) {
          entry.place = 'ram';
        }
      }
    },
    release: (keys) => {
      for (const key of keys) {
        held.delete(key);
      }
    },
    memory: () => heldReportOf([...held.values()], STUB_PART_BYTES),
    clear: () => {
      held.clear();
    },
  };
};
