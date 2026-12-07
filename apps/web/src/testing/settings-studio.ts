import { SettingsSchema } from '@onart/contracts';

import { fakeKeysStudio } from './keys-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { KeysStudio } from './keys-studio.ts';
import type { FoldersStatus, NetworkInForce, PathsInForce, Settings } from '@onart/contracts';

/** A studio that also answers `settings.get`, for tests of the settings page. */
export interface SettingsStudio extends KeysStudio {
  /** What `settings.get` answers next; change it, then `gallery.studio.emit` a `settings.changed`. */
  settings: Settings;
  /** The `pathsInForce` that `settings.get` answers beside `settings`. */
  pathsInForce: PathsInForce;
  /** The `networkInForce` that `settings.get` answers beside `settings`. */
  networkInForce: NetworkInForce;
  /** What `settings.folders` answers: the weight and the free room of each folder in force. */
  folders: FoldersStatus;
  /** How many times `settings.get` was called. */
  gets: () => number;
  /** Makes `settings.get` fail (the studio does not answer) until `false`. */
  failSettings: (fail: boolean) => void;
  /** Holds `settings.get` unanswered (the settings are on their way); the returned function lets it answer. */
  holdSettings: () => () => void;
}

/** The settings of a fresh studio, through the contract's schema: the default local LLM server, no key, no extra hosts or folders, every model on the GPU, every model file the default one. */
export const fakeSettings = (): Settings =>
  SettingsSchema.parse({
    llm: { baseUrl: 'http://127.0.0.1:8080/v1', apiKeySet: false, temperature: 0.4 },
    network: { allowedHosts: [], lan: true, port: 9240 },
    paths: {},
    devices: { textEncoder: {} },
    models: { variants: {} },
  });

/** How a fresh studio listens: on the home network, one address for the phone. */
const fakeNetworkInForce = (): NetworkInForce => ({
  lan: true,
  port: 9240,
  phoneUrls: ['http://192.168.1.20:9240'],
  pinned: false,
});

/** The folders a fresh studio uses: the engine home, the first writable model root and the gallery of the first project. */
const fakePathsInForce = (): PathsInForce => ({
  engine: 'E:\\MyStudio\\engines',
  models: 'E:\\MyStudio\\data\\models',
  gallery: 'E:\\out',
});

/** The weight and the free room of the folders a fresh studio uses (`fakePathsInForce`). */
const fakeFolders = (): FoldersStatus => ({
  gallery: { path: 'E:\\out', bytes: Math.round(4.2 * 1024 ** 3), free: 120 * 1024 ** 3 },
  models: { path: 'E:\\MyStudio\\data\\models', bytes: 40 * 1024 ** 3, free: 120 * 1024 ** 3 },
  engine: { path: 'E:\\MyStudio\\engines', bytes: null, free: 120 * 1024 ** 3 },
  data: { path: 'E:\\MyStudio\\data', free: 120 * 1024 ** 3 },
});

/** `fakeKeysStudio` with `settings.get` and `settings.folders` grafted onto its client (the other `settings` procedures keep failing, as unfaked). */
export function fakeSettingsStudio(frames = 3): SettingsStudio {
  const keys = fakeKeysStudio(frames);
  let calls = 0;
  let failing = false;
  let gate: Promise<void> = Promise.resolve();
  const studio: SettingsStudio = {
    ...keys,
    settings: fakeSettings(),
    pathsInForce: fakePathsInForce(),
    networkInForce: fakeNetworkInForce(),
    folders: fakeFolders(),
    gets: () => calls,
    failSettings: (fail) => {
      failing = fail;
    },
    holdSettings: () => {
      let release = (): void => undefined;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
  const base = keys.gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  keys.gallery.studio.client = {
    ...base,
    settings: {
      ...base.settings,
      folders: () => Promise.resolve(structuredClone(studio.folders)),
      get: () => {
        calls += 1;
        return gate.then(() =>
          failing
            ? Promise.reject(new Error('studio unreachable'))
            : structuredClone({
                ...studio.settings,
                pathsInForce: studio.pathsInForce,
                networkInForce: studio.networkInForce,
              }),
        );
      },
    },
  } as unknown as StudioClient;
  return studio;
}

/**
 * Keeps `settings` of a studio built by spreading `base` on one object: the spread copied the plain field, so a test
 * that sets `studio.settings` would not reach what `settings.get` reads. Call it right after the spread.
 */
export function shareSettings(studio: SettingsStudio, base: SettingsStudio): void {
  Object.defineProperty(studio, 'settings', {
    get: () => base.settings,
    set: (value: Settings) => {
      base.settings = value;
    },
    enumerable: true,
  });
  Object.defineProperty(studio, 'pathsInForce', {
    get: () => base.pathsInForce,
    set: (value: PathsInForce) => {
      base.pathsInForce = value;
    },
    enumerable: true,
  });
  Object.defineProperty(studio, 'networkInForce', {
    get: () => base.networkInForce,
    set: (value: NetworkInForce) => {
      base.networkInForce = value;
    },
    enumerable: true,
  });
  Object.defineProperty(studio, 'folders', {
    get: () => base.folders,
    set: (value: FoldersStatus) => {
      base.folders = value;
    },
    enumerable: true,
  });
}
