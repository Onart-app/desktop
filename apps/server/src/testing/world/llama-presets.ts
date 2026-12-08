/**
 * llama.cpp in the world (the engine block's second row): a stub `llama-server.exe` in the world's own engines folder whose text is
 * its build (what the world's `--version` reads), a fake release of the pinned build (`makeFakeLlamaRelease`: two zips with the real
 * pin's shape) and the presets that put the row in every state a review looks at: latest, an update, not there, a folder the studio
 * does not read, downloading, failed. Each is the same calls the SPA makes (`environment.install | sync | cancel` with
 * `engine: 'llama'`), plus the stub file's text. Nothing starts a llama-server and nothing touches the real `engines` folder.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { parseLlamaHelp } from '@onart/infra';
import { LLAMA_HELP, makeFakeLlamaRelease, withFakeArchives } from '@onart/infra/testing';

import { worldEnginesDir } from './environment-presets.ts';

import type { LlmOverrides } from '../../llm-runtime.ts';
import type { Switches } from './fake-network.ts';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** The build the world ships (its pin) and the stub holds at the start. */
const PINNED = 12327;
/** An older build, for the update. */
const OLDER = 11620;
/** What each fake zip is padded with, so a download has a size to show progress of. */
const PAD_BYTES = 12 * 1024 ** 2;

/** The world's engines folder and the stub file in it. */
const placesOf = (dataDir: string) => {
  const enginesDir = worldEnginesDir(dataDir);
  return { enginesDir, exe: join(enginesDir, 'llama', 'llama-server.exe') };
};

/** The build a stub file's text names, or undefined when it names none (a folder the studio cannot read). */
const buildOfText = (text: string): number | undefined => {
  const build = Number.parseInt(text, 10);
  return Number.isFinite(build) ? build : undefined;
};

/** The world's fake llama.cpp release, whose answers follow `switches.llamaDownload`: the same zips at every call. */
const worldLlamaRelease = (switches: Switches) =>
  makeFakeLlamaRelease(PINNED, () => switches.llamaDownload, PAD_BYTES);

/**
 * What the world's download chain fetches: the fake release's zips by their pinned address, every other request through `other` (the
 * world's network).
 */
const withWorldLlamaRelease = (switches: Switches, other: typeof fetch): typeof fetch => {
  const release = worldLlamaRelease(switches);
  const urls = new Set(release.pin.assets.map((asset) => asset.url));
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    return urls.has(url) ? release.fetch(input, init) : other(input, init);
  };
};

/**
 * The world's download chain: the files an install of the fake engine asks for (the fake archives, the fixture's Python and package
 * files), the fake llama.cpp release's zips, and every other address through `other` (the world's network).
 */
export const worldDownloader = (switches: Switches, other: typeof fetch) => ({
  fetch: withFakeArchives(withWorldLlamaRelease(switches, other)),
  maxAttempts: 1,
  retryBaseMs: 1,
});

/**
 * The LLM runtime's engine doors for a world: the engines folder, the stub file, the pin of the fake release behind
 * `switches.llamaDownload` (its zips come through the world's download chain), the build read from the stub's text and the options read
 * from a recorded `--help`.
 */
export const worldLlamaEngine = (
  dataDir: string,
  switches: Switches,
): Pick<LlmOverrides, 'enginesDir' | 'exe' | 'build' | 'flags' | 'pin' | 'probeBuilt'> => {
  const { enginesDir, exe } = placesOf(dataDir);
  mkdirSync(join(enginesDir, 'llama'), { recursive: true });
  writeFileSync(exe, String(PINNED));
  const release = worldLlamaRelease(switches);
  const readBuild = async (file: string) =>
    buildOfText(await readFile(file, 'utf8').catch(() => ''));
  return {
    enginesDir,
    exe,
    build: () => readBuild(exe),
    flags: () => Promise.resolve(parseLlamaHelp(LLAMA_HELP)),
    pin: () => Promise.resolve(release.pin),
    probeBuilt: async (file) => ({ build: await readBuild(file), options: true }),
  };
};

const llamaOf = async (world: World) => (await world.client.environment.status()).llama;

const waitLlama = (world: World, state: string) =>
  waitFor(async () => {
    const now = await llamaOf(world);
    if (now?.state === 'failed' && state !== 'failed') {
      throw new Error(`the llama.cpp run failed: ${now.reason}`); // a run that cannot reach its state says why, not a timeout
    }
    return now?.state === state;
  }, `llama.cpp to read ${state}`);

/**
 * Puts llama.cpp at rest: a run going is cancelled, a failure forgotten (a run that goes through says it), the download serves
 * again. What stands on disk is the caller's to set next.
 */
const settle = async (world: World): Promise<void> => {
  const { exe } = placesOf(world.dataDir);
  world.switches.llamaDownload = 'ok';
  await world.client.environment.cancel({ engine: 'llama' });
  if ((await llamaOf(world))?.state === 'failed') {
    writeFileSync(exe, String(OLDER));
    await world.client.environment.sync({ engine: 'llama' });
    await waitLlama(world, 'supplied');
  }
};

/** Writes the stub's text (what the world's `--version` reads) after settling; `undefined` removes the file. */
const stand = async (world: World, text: string | undefined): Promise<unknown> => {
  await settle(world);
  const { exe } = placesOf(world.dataDir);
  if (text === undefined) {
    rmSync(exe, { force: true });
  } else {
    writeFileSync(exe, text);
  }
  // an open page redraws from the event, as it does for `environment.sync`: the stub file changed under the studio's reading
  const status = await world.client.environment.status();
  world.studio.events.publish({ type: 'environment.status', data: status });
  return status.llama;
};

/** From an older build, starts an update whose download does `how`, and answers the llama state once it reads `state`. */
const updateTo = async (
  world: World,
  how: Switches['llamaDownload'],
  state: 'updating' | 'failed',
): Promise<unknown> => {
  await stand(world, String(OLDER));
  world.switches.llamaDownload = how;
  await world.client.environment.sync({ engine: 'llama' });
  await waitLlama(world, state);
  return llamaOf(world);
};

/** The presets of this file (spread into `PRESETS`). */
export const LLAMA_PRESETS: Readonly<Record<string, Preset>> = {
  'llama/latest': {
    about:
      'llama.cpp is the build the app ships (the world’s start): the row shows its version with the check (then `reload`); answers `environment.status`’s `llama`',
    run: (world) => stand(world, String(PINNED)),
  },
  'llama/update': {
    about:
      'llama.cpp is an older build than the app ships: the row offers «Оновити рушій» (then `reload`); the SPA’s update downloads the fake zips and switches the folders; answers `llama`',
    run: (world) => stand(world, String(OLDER)),
  },
  'llama/missing': {
    about:
      'there is no llama-server: the row says «Не встановлено» with «Завантажити рушій» (then `reload`); the SPA’s download builds the folder from the fake zips; answers `llama`',
    run: (world) => stand(world, undefined),
  },
  'llama/own': {
    about:
      'the llama-server file names no build the studio can read: the row says «Встановлено» and offers no button (then `reload`); answers `llama`',
    run: (world) => stand(world, ''),
  },
  'llama/updating': {
    about:
      'an update is running and stays half-way through its download until it is cancelled (the SPA’s «Зупинити»); answers `llama`',
    run: (world) => updateTo(world, 'hold', 'updating'),
  },
  'llama/failed': {
    about:
      'the last update failed at its download: `?kind=network` (the server did not answer; the default) or `supply` (the file is not the pinned one); the SPA’s «Повторити» runs it again through; answers `llama`',
    run: (world, query) => {
      const kind = query.get('kind') ?? 'network';
      if (kind !== 'network' && kind !== 'supply') {
        throw new Error('?kind= must be network or supply');
      }
      return updateTo(world, kind, 'failed');
    },
  },
};
