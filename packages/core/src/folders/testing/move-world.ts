import { AppError } from '@onart/contracts';

import { eventsOfType, makeMemoryEventBus } from '../../events/testing/index.ts';
import { makeMemoryGalleryFiles } from '../../projects/testing/index.ts';
import { makeFixedClock } from '../../system/testing/index.ts';
import { makeMoveFolder } from '../application/move-folder.ts';
import { makeMemoryFolderDisk, makeMemoryMoveJournal } from './index.ts';

import type { FolderRefusal, MoveGallery } from '../../projects/index.ts';
import type { FolderKindRow } from '../application/move-folder.ts';
import type { EngineMove, Ends, MoveJournalEntry } from '../application/ports.ts';
import type { FolderRoomRefusal, StudioEvent } from '@onart/contracts';

export const OLD = 'E:\\Models';
export const NEW = 'F:\\Models';
export const ENGINE_OLD = 'E:\\Engine\\comfy';
export const ENGINE_NEW = 'F:\\Engine\\comfy';
export const LLAMA_OLD = 'E:\\Engine\\llama';
export const LLAMA_NEW = 'F:\\Engine\\llama';

/** What a test turns in the world: the folders in force and the switches that make a move refuse, wait or hear of its steps. */
const makeState = () => ({
  models: OLD as string | undefined,
  engine: ENGINE_OLD,
  busy: undefined as string | undefined,
  notOwned: undefined as string | undefined,
  /** The folder of another copy of Onart whose record lists the folder a move leaves. */
  sharedBy: undefined as string | undefined,
  llama: false,
  /** The old engine home holds an engine of ours. */
  engineHeld: true,
  /** The engine's switch is refused. */
  engineSwitchFails: false,
  /** What the engine's clear throws: none installed (no install record to clear by), or a real failure. */
  engineClear: undefined as 'not-installed' | 'fails' | undefined,
  /** Runs when the engine is rebuilt at the target. */
  onRebuild: undefined as (() => void) | undefined,
  gate: undefined as Promise<void> | undefined,
  onSwitch: undefined as (() => void) | undefined,
  galleryMoving: false,
  /** The folder rules refuse the models' place (what `judge` of a row answers). */
  ruleRefusal: undefined as FolderRefusal | undefined,
  /** What the folder's own place says against the engines and the models (what `fit` answers). */
  fit: undefined as FolderRoomRefusal | undefined,
});
type State = ReturnType<typeof makeState>;

/** The Onart folder the state stands in: the old one, the new one, or none while the models and the engine stand apart. */
const rootOf = (state: State): string | undefined => {
  if (state.models === OLD && state.engine === ENGINE_OLD) return 'E:\\Studio';
  return state.models === NEW && state.engine === ENGINE_NEW ? 'F:\\Studio' : undefined;
};

/** A row over the state: it records its holds, releases and switches in `calls`. */
const makeRow = (
  { state, calls }: { state: State; calls: string[] },
  folder: () => string | undefined,
  adopt: (to: string) => void,
  engine?: EngineMove,
): FolderKindRow => ({
  folder,
  judge: () => state.ruleRefusal,
  busy: () => state.busy,
  notOwned: () => state.notOwned,
  sharedWith: () => Promise.resolve(state.sharedBy),
  hold: async () => {
    calls.push('hold');
    await state.gate;
    return () => {
      calls.push('release');
    };
  },
  switchTo: (to) => {
    calls.push('switch');
    adopt(to);
    state.onSwitch?.();
    return Promise.resolve();
  },
  engine,
});

/** An engine that records its rebuild and its clear, with a llama folder beside it when the state says so. */
const makeEngine = (state: State, calls: string[]): EngineMove => ({
  holds: () => Promise.resolve(state.engineHeld),
  estimate: () => Promise.resolve(4_000),
  rebuild: (to) => {
    calls.push(`rebuild ${to}`);
    state.onRebuild?.();
    return Promise.resolve();
  },
  clear: (from) => {
    calls.push(`clear ${from}`);
    if (state.engineClear === 'not-installed') {
      return Promise.reject(
        new AppError('ENGINE_UNAVAILABLE', 'The engine is not installed', {
          details: { reason: 'not-installed' },
        }),
      );
    }
    return state.engineClear === 'fails'
      ? Promise.reject(new Error('the engine home could not be cleared'))
      : Promise.resolve(2);
  },
  alongside: () => (state.llama ? { from: LLAMA_OLD, to: LLAMA_NEW } : undefined),
});

/** A gallery that is idle (or moving, by the state) and records the entries it is asked to end. */
const makeGallery = (state: State, resumed: Ends[]): MoveGallery => ({
  status: () =>
    state.galleryMoving
      ? {
          state: 'moving',
          from: 'E:\\G',
          to: 'F:\\G',
          phase: 'copying',
          files: 1,
          filesDone: 0,
          bytes: 1,
          bytesDone: 0,
        }
      : { state: 'idle' },
  guard: (work) => work(),
  move: () => Promise.reject(new Error('the gallery is not moved here')),
  room: () => Promise.resolve({ bytes: 7, free: 9 }),
  resume: (ends) => {
    resumed.push(ends);
    return Promise.resolve();
  },
  stop: () => Promise.resolve(),
});

/** The models folder with three files, a models row, an engine row over a recording engine (a llama folder beside it), and a gallery that is idle. */
export const world = (options: { journal?: MoveJournalEntry } = {}) => {
  const files = makeMemoryGalleryFiles({
    [`${OLD}\\checkpoints\\a.safetensors`]: 'weights-a',
    [`${OLD}\\loras\\b.safetensors`]: 'weights-b!',
    [`${OLD}\\readme.txt`]: 'notes',
    [`${LLAMA_OLD}\\llama-server.exe`]: 'server',
    [`${LLAMA_OLD}\\ggml.dll`]: 'ggml',
  });
  const calls: string[] = [];
  const state = makeState();
  const galleryResumed: Ends[] = [];
  const journal = makeMemoryMoveJournal(options.journal);
  const disk = makeMemoryFolderDisk((path) => {
    files.remove(path);
  });
  const clock = makeFixedClock('2026-11-29T08:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const failures: unknown[] = [];
  const folders = makeMoveFolder({
    gallery: makeGallery(state, galleryResumed),
    rows: {
      models: makeRow(
        { state, calls },
        () => state.models,
        (to) => {
          state.models = to;
        },
      ),
      engine: makeRow(
        { state, calls },
        () => state.engine,
        (to) => {
          if (state.engineSwitchFails) {
            throw new Error('the engine folder was refused');
          }
          state.engine = to;
        },
        makeEngine(state, calls),
      ),
    },
    // the Onart folder holds both: `D:\Studio` carries the models and the engine to `F:\Studio`; one in each folder makes none
    root: {
      folder: () => rootOf(state),
      ends: () => ({
        models: { from: OLD, to: NEW },
        engine: { from: ENGINE_OLD, to: ENGINE_NEW },
      }),
      switchTo: ({ models, engine }) => {
        calls.push('switch both');
        if (state.engineSwitchFails) {
          return Promise.reject(new Error('the folders were refused'));
        }
        state.models = models;
        state.engine = engine;
        state.onSwitch?.();
        return Promise.resolve();
      },
    },
    files,
    fit: () => Promise.resolve(state.fit),
    disk,
    journal,
    bus,
    clock,
    onFailure: (error) => failures.push(error),
  });
  const events = (): StudioEvent[] => eventsOfType(bus, 'folders.move');
  return { folders, files, state, calls, journal, disk, events, failures, galleryResumed };
};
