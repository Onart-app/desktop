import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { queueHasWork, STUDIO_AT_WORK } from '@onart/contracts';
import { makeManageLlamaEngine } from '@onart/core';
import {
  buildLlamaAside,
  LLAMA_EXE,
  LLAMA_FOLDER,
  makeLlamaBuildReader,
  makeLlamaFlagReader,
  readEnginePins,
  systemClock,
} from '@onart/infra';

import { llmFlagsToStart } from './settings-llm.ts';

import type { LlamaEngine } from '@onart/contracts';
import type { ActFiles, LlmRuntime, ManageLlamaEngine, Scheduler } from '@onart/core';
import type { EngineFlagNames, LlamaPin, LlamaProbe } from '@onart/infra';
import type { Logger } from 'pino';
import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { LlmFlagHooks } from './settings-llm.ts';

/**
 * llama-server's side of the engine block: what the studio reads of the file (its names, its build), the start flags it passes
 * and the download and update of the pinned build. Everything that touches the engines folder is here.
 */

/** What a test replaces besides the runtime's own overrides: the reads and the download of the pinned zips. */
export interface LlamaSideOverrides {
  readonly enginesDir?: string | undefined;
  readonly flags?: (() => Promise<EngineFlagNames | undefined>) | undefined;
  readonly pin?: (() => Promise<LlamaPin | undefined>) | undefined;
  readonly probeBuilt?: LlamaProbe | undefined;
  /** Reads the build of the exe; the real `--version` where a launcher is wired, none otherwise. */
  readonly build?: (() => Promise<number | undefined>) | undefined;
  /** A launcher is wired (the production studio): the real `--help` is read, and the engines folder is the root in force (`enginesRootOf`). */
  readonly real: boolean;
}

/** What the environment binds late (it is built after the runtime): llama.cpp's news and its wait for ComfyUI's install. */
export interface LlamaLink {
  announce: ((llama: LlamaEngine) => void) | undefined;
  exclusive: (() => string | undefined) | undefined;
  /** Told the folder the build in use was renamed to after a switch: its removal waits for the new build's first `ready`. */
  switched: ((previous: string) => void) | undefined;
  /** The acts' file source over the studio's download chain: the pinned zips come through it, a row each in «Завантаження». */
  files: ActFiles | undefined;
}

/**
 * A reader over the exe in force now: the file read once per identity is kept for the path it was made for, and a changed path
 * (the engines' root moved) makes a new reader at once.
 */
const readerAt = <T>(
  exe: () => string,
  make: (exe: string) => () => Promise<T>,
): (() => Promise<T>) => {
  let kept: { readonly path: string; readonly read: () => Promise<T> } | undefined;
  return () => {
    const path = exe();
    if (kept?.path !== path) {
      kept = { path, read: make(path) };
    }
    return kept.read();
  };
};

/** The flags the running server was given by its last start. */
interface LlamaFlags {
  readonly hooks: Omit<LlmFlagHooks, 'changed'>;
  /** What each start passes after the studio's own words: read at every spawn, the spawn's words kept. */
  readonly extraArgs: () => Promise<readonly string[]>;
}

/**
 * The helper's start flags: the names the installed llama-server takes (its `--help`, read once per file and kept), the stored words
 * it still takes, and the words the running server was started with (`null` while it does not run).
 */
const makeLlamaFlags = (context: {
  readonly config: () => StudioConfig;
  readonly log: Logger;
  readonly exe: () => string;
  readonly overrides: LlamaSideOverrides;
  /** The server's process is up or on its way: `started` is a fact only then. */
  readonly running: () => boolean;
}): LlamaFlags => {
  const read =
    context.overrides.flags ??
    (context.overrides.real
      ? readerAt(context.exe, (exe) => makeLlamaFlagReader({ exe }))
      : () => Promise.resolve(undefined));
  let known: EngineFlagNames | undefined;
  let started: readonly string[] | null = null;
  const ensure = async (): Promise<EngineFlagNames | undefined> => {
    known = (await read()) ?? known;
    return known;
  };
  return {
    hooks: {
      ensure,
      known: () => known,
      started: () => (context.running() ? started : null),
    },
    extraArgs: async () => {
      const { kept, dropped } = llmFlagsToStart(context.config().llm.flags, await ensure());
      started = kept;
      if (dropped.length > 0) {
        context.log
          .child({ module: 'llm' })
          .warn({ dropped }, 'helper flags the installed llama-server would stop on were left out');
      }
      return kept;
    },
  };
};

/** The pin the app ships (`engines/comfy/engine-pins.json`, read at each call), or the test's. */
const pinOf =
  (layout: RuntimeLayout, overrides: LlamaSideOverrides) =>
  async (): Promise<LlamaPin | undefined> =>
    overrides.pin === undefined
      ? (await readEnginePins(resolve(layout.engineResources)).catch(() => undefined))?.llama
      : overrides.pin();

/** What llama.cpp's update is built from. */
interface LlamaUpdateContext {
  readonly layout: RuntimeLayout;
  /** The engines' root in force now, read at each start and status (`paths.engine` is live). */
  readonly enginesDir: () => string;
  readonly scheduler: Scheduler;
  readonly log: Logger;
  readonly overrides: LlamaSideOverrides;
  readonly runtime: () => LlmRuntime;
  readonly exe: () => string;
  readonly engineBuild: () => Promise<number | undefined>;
  readonly news: (llama: LlamaEngine) => void;
  /** Why the update must wait for ComfyUI's own install (read at each start), or undefined. */
  readonly exclusive: () => string | undefined;
  readonly link: LlamaLink;
}

/**
 * llama.cpp's download and update over the studio's lane: the pinned zips are fetched, checked and unpacked beside the folder in use
 * (`buildLlamaAside`), then the folders are switched in a turn of the GPU lane with the helper stopped (`withServerStopped`), so no
 * file moves under a running server and nothing starts it meanwhile. A studio with no launcher and no engines folder of its own
 * (a test's, an agent's world) never touches an engines folder: the update refuses.
 */
const makeLlamaUpdate = (context: LlamaUpdateContext): ManageLlamaEngine => {
  const { layout, scheduler, overrides, runtime, exe, engineBuild } = context;
  const pin = pinOf(layout, overrides);
  // the root in force now, only when the exe in use is its own: a studio given another exe (a test's) never switches the real folder
  const enginesDirNow = (): string | undefined => {
    const dir = context.enginesDir();
    return overrides.enginesDir !== undefined ||
      (overrides.real && resolve(exe()) === resolve(dir, LLAMA_FOLDER, LLAMA_EXE))
      ? dir
      : undefined;
  };
  return makeManageLlamaEngine({
    clock: systemClock,
    read: async () => ({
      present: await access(exe()).then(
        () => true,
        () => false, // a missing exe is the answer: not supplied
      ),
      build: await engineBuild(),
      pinned: (await pin())?.build,
    }),
    busy: () => (queueHasWork(scheduler.status()) ? STUDIO_AT_WORK : context.exclusive()),
    publish: context.news,
    onFailure: (error) => {
      context.log.child({ module: 'llm' }).error({ err: error }, 'the llama.cpp update failed');
    },
    run: async ({ signal, onStep }) => {
      const pinned = await pin();
      const enginesDir = enginesDirNow();
      if (enginesDir === undefined || pinned === undefined) {
        throw new Error('this studio does not supply llama-server');
      }
      const built = await buildLlamaAside({
        enginesDir,
        pin: pinned,
        inUse: await engineBuild(),
        signal,
        onStep,
        vcDir: layout.vcDir,
        files: context.link.files,
        probe: overrides.probeBuilt,
      });
      onStep({ step: 'switch', index: 4, total: 4 });
      // in a turn of the lane with the helper ended: nothing holds a file of the folder and nothing starts it until the rename is done
      const previous = await runtime().withServerStopped('llama.cpp', built.switchIn, signal);
      // the build it replaced stays only until the new one first answers ready
      if (previous !== undefined) context.link.switched?.(previous);
      context.log
        .child({ module: 'llm' })
        .info({ build: built.build, folder: join(enginesDir, LLAMA_FOLDER) }, 'llama.cpp updated');
    },
  });
};

/** llama-server's side of the studio: its start flags, its build, its download and update, and what the environment binds late. */
export interface LlamaSide {
  readonly flags: LlmFlagHooks;
  /** Read at every spawn by the runtime. */
  readonly extraArgs: () => Promise<readonly string[]>;
  readonly update: ManageLlamaEngine;
  readonly link: LlamaLink;
  readonly engineBuild: () => Promise<number | undefined>;
}

/** What {@link makeLlamaSide} is built from; `runtime` is read lazily, the side being built before the runtime it serves. */
export interface LlamaSideContext {
  readonly config: () => StudioConfig;
  readonly layout: RuntimeLayout;
  readonly enginesDir: () => string;
  readonly scheduler: Scheduler;
  readonly log: Logger;
  readonly exe: () => string;
  readonly overrides: LlamaSideOverrides;
  readonly runtime: () => LlmRuntime;
}

/** Puts llama-server's flags, build and update together over one exe. */
export const makeLlamaSide = (context: LlamaSideContext): LlamaSide => {
  const { overrides, exe } = context;
  const link: LlamaLink = {
    announce: undefined,
    exclusive: undefined,
    switched: undefined,
    files: undefined,
  };
  const flags = makeLlamaFlags({
    ...context,
    running: () => {
      const { state } = context.runtime().status();
      return state === 'starting' || state === 'ready';
    },
  });
  const engineBuild =
    overrides.build ??
    (overrides.real
      ? readerAt(exe, (path) => makeLlamaBuildReader({ exe: path }))
      : () => Promise.resolve(undefined));
  const update = makeLlamaUpdate({
    ...context,
    engineBuild,
    link,
    news: (llama) => {
      link.announce?.(llama);
    },
    exclusive: () => link.exclusive?.(),
  });
  return {
    flags: { ...flags.hooks, changed: () => context.runtime().applyFlags() },
    extraArgs: flags.extraArgs,
    update,
    link,
    engineBuild,
  };
};
