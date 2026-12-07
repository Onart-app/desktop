import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { placeKey } from '../../storage/index.ts';
import { makeRemoveBuild } from './remove-build.ts';
import { sweepOldBuilds } from './sweep-old-builds.ts';

import type { BuildState, PlaceSpec } from '../../storage/index.ts';

const build = (name: string, state: BuildState | undefined, kind: PlaceSpec['kind'] = 'engine') =>
  ({
    kind,
    label: name,
    path: `E:\\Engines\\${name}`,
    readOnly: false,
    owner: 'studio',
    ...(state === undefined ? {} : { build: { state } }),
  }) satisfies PlaceSpec;

describe('sweeping the old engine builds', () => {
  it('removes only the builds in state free, through the removal act, and lists what of his stayed', async () => {
    const specs = [
      build('comfy', 'in-use'),
      build('comfy-v1', 'free'),
      build('llama-b1', 'free'),
      build('llama-b2.part', 'updating'),
      build('comfy-hand', 'foreign'),
      build('models', undefined, 'diffusion'),
    ];
    const removed: string[] = [];
    const removeBuild = makeRemoveBuild({
      places: () => Promise.resolve(specs),
      count: { places: () => [], recount: () => Promise.resolve() },
      remover: (folder) => {
        removed.push(folder);
        return Promise.resolve(
          folder.endsWith('comfy-v1') ? { files: 2, bytes: 90 } : { files: 0, bytes: 0 },
        );
      },
    });

    const report = await sweepOldBuilds(() => Promise.resolve(specs), removeBuild);

    expect(removed).toEqual(['E:\\Engines\\comfy-v1', 'E:\\Engines\\llama-b1']);
    expect(report.removed).toEqual([
      { path: 'E:\\Engines\\comfy-v1', kept: { files: 2, bytes: 90 } },
      { path: 'E:\\Engines\\llama-b1', kept: { files: 0, bytes: 0 } },
    ]);
    expect(report.refused).toEqual([]);
  });

  it('leaves a build the act refuses at that moment, and a failing one, without stopping the others', async () => {
    const specs = [build('comfy-a', 'free'), build('comfy-b', 'free'), build('comfy-c', 'free')];
    const asked: string[] = [];
    const removeBuild = (key: string) => {
      asked.push(key);
      if (key === placeKey('engine', specs[0]?.path ?? '')) {
        return Promise.reject(new AppError('CONFLICT', 'in use'));
      }
      return key === placeKey('engine', specs[1]?.path ?? '')
        ? Promise.reject(new Error('disk'))
        : Promise.resolve({ freedBytes: 1, kept: { files: 0, bytes: 0 } });
    };

    const report = await sweepOldBuilds(() => Promise.resolve(specs), removeBuild);

    expect(asked).toHaveLength(3);
    expect(report.removed.map((one) => one.path)).toEqual(['E:\\Engines\\comfy-c']);
    expect(report.failed.map((one) => one.path)).toEqual(['E:\\Engines\\comfy-b']);
  });
});
