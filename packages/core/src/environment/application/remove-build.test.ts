import { describe, expect, it } from 'vitest';

import { placeKey } from '../../storage/index.ts';
import { makeRemoveBuild } from './remove-build.ts';

import type { BuildRemover } from './remove-build.ts';
import type { BuildState, PlaceSpec } from '../../storage/index.ts';
import type { StoragePlace } from '@onart/contracts';

const build = (name: string, state: BuildState): PlaceSpec => ({
  kind: 'engine',
  label: name,
  path: `E:\\Engines\\${name}`,
  readOnly: false,
  owner: 'studio',
  build: { state },
});

const keyOf = (spec: PlaceSpec): string => placeKey(spec.kind, spec.path);

/** The place the count holds for `spec`: counted to the end, `bytes` on disk. */
const counted = (spec: PlaceSpec, bytes: number): StoragePlace => ({
  key: keyOf(spec),
  kind: spec.kind,
  label: spec.label,
  path: spec.path,
  drive: 'E:',
  readOnly: false,
  owner: spec.owner,
  bytes,
  files: 1,
  state: 'counted',
  measuredAt: null,
});

const world = (specs: readonly PlaceSpec[], over?: BuildRemover) => {
  const removed: string[] = [];
  const recounted: unknown[] = [];
  const remover: BuildRemover =
    over ??
    ((folder) => {
      removed.push(folder);
      return Promise.resolve({ files: 1, bytes: 40 });
    });
  const remove = makeRemoveBuild({
    places: () => Promise.resolve(specs),
    remover,
    count: {
      places: () => specs.map((spec) => counted(spec, 100)),
      recount: (kinds) => {
        recounted.push(kinds);
        return Promise.resolve();
      },
    },
  });
  return { remove, removed, recounted };
};

describe('removing an engine build', () => {
  it('removes an old build by its folder, answers the bytes freed and what of his stayed, and counts the engines again', async () => {
    const old = build('comfy-v1', 'free');
    const w = world([build('comfy', 'in-use'), old]);

    const answer = await w.remove(keyOf(old));

    expect(answer).toEqual({ freedBytes: 60, kept: { files: 1, bytes: 40 } });
    expect(w.removed).toEqual([old.path]);
    expect(w.recounted).toEqual([['engine']]);
  });

  it('removes the install’s cache folder the same way, and counts the caches again', async () => {
    const wheels: PlaceSpec = { ...build('wheels', 'free'), kind: 'cache' };
    const w = world([build('comfy', 'in-use'), wheels]);

    await w.remove(keyOf(wheels));

    expect(w.removed).toEqual([wheels.path]);
    expect(w.recounted).toEqual([['cache']]);
  });

  it.each([
    ['the build in force', 'in-use', 'in-use'],
    ['a build being made, or any build while an install, update or sync runs', 'updating', 'busy'],
    ['a folder the studio did not make', 'foreign', 'not-ours'],
  ] as const)('refuses %s and removes nothing', async (_what, state, reason) => {
    const target = build('comfy-v2.part', state);
    const w = world([build('comfy', 'in-use'), target]);

    const refusal: unknown = await w.remove(keyOf(target)).catch((error: unknown) => error);

    expect(refusal).toMatchObject({ code: 'CONFLICT', details: { reason } });
    expect(w.removed).toEqual([]);
    expect(w.recounted).toEqual([]);
  });

  it('refuses a folder the engine says is not its own, and a key no build holds', async () => {
    const hand = build('llama-b9', 'free');
    const w = world([build('comfy', 'in-use'), hand], () => Promise.resolve(undefined));

    const refusal: unknown = await w.remove(keyOf(hand)).catch((error: unknown) => error);
    const unknown_: unknown = await w.remove('engine:e:\\nowhere').catch((error: unknown) => error);

    expect(refusal).toMatchObject({ code: 'CONFLICT', details: { reason: 'not-ours' } });
    expect(unknown_).toMatchObject({ code: 'NOT_FOUND' });
    expect(w.recounted).toEqual([]);
  });
});
