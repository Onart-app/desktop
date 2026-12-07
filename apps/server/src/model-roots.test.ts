import { describe, expect, it } from 'vitest';

import { catalogRoots, loraFolders, modelRoots } from './model-roots.ts';

import type { StudioConfig } from './config.ts';

/** A config of the given models folders; `guardedDrive` null stands for an installed app, which guards no drive. */
const configWith = (
  models?: string,
  modelsHome?: string,
  guardedDrive: string | null = 'C:',
): StudioConfig =>
  ({
    paths: models === undefined ? {} : { models },
    modelsHome,
    loras: {},
    guardedDrive: guardedDrive ?? undefined,
  }) as unknown as StudioConfig;

describe('the models folder', () => {
  it('is paths.models, else the app’s own folder, and nothing else', () => {
    expect(modelRoots(configWith('D:\\models', 'E:\\home'))).toEqual(['D:\\models']);
    expect(modelRoots(configWith(undefined, 'E:\\home'))).toEqual(['E:\\home']);
    expect(catalogRoots(configWith('D:\\models'))).toEqual([
      { path: 'D:\\models', readOnly: false },
    ]);
    expect(loraFolders(configWith('D:\\models'))).toEqual(['D:\\models\\loras']);
  });

  it('is read-only on the guarded drive, and writable for an installed app that guards none', () => {
    expect(catalogRoots(configWith('c:\\models'))).toEqual([
      { path: 'c:\\models', readOnly: true },
    ]);
    expect(catalogRoots(configWith('c:\\models', undefined, null))).toEqual([
      { path: 'c:\\models', readOnly: false },
    ]);
  });
});
