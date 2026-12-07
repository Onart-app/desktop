import { loaderTableOf, refusedNodeReason } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { loadEngineObjectInfo } from './engine-object-info.ts';
import { TEMPLATE_ENTRIES } from './index.ts';

// A loader is what the engine's node list says it is, never
// a class name's look. A template graph may hold any class of the list except a node that makes ComfyUI read a model file again
// (hooks, torch compile). One rule for every entry, the one `checkGraph` runs.

describe('template graphs against the refused nodes', () => {
  it.each(TEMPLATE_ENTRIES.map((entry) => [entry.manifest.id, entry] as const))(
    '%s names no refused node',
    (_id, entry) => {
      const reasons = Object.values(entry.graph).flatMap(
        (node) => refusedNodeReason(node.class_type) ?? [],
      );
      expect(reasons).toEqual([]);
    },
  );
});

describe('the loaders of the pinned node list', () => {
  it('derives which loaders hold and which are the engine’s own; a capture with files in its folders fails here', async () => {
    const table = loaderTableOf(await loadEngineObjectInfo());
    const sides = Object.entries(table).map(
      ([name, row]) => `${row.side} ${name}: ${row.role} ← ${row.files.join(', ')}`,
    );
    expect(sides.sort()).toMatchSnapshot();
  });

  it('holds the classes it held before under the roles and files they had', async () => {
    const table = loaderTableOf(await loadEngineObjectInfo());
    const held = (names: Record<string, string>) =>
      Object.fromEntries(
        Object.keys(names).map((name) => [
          name,
          table[name]?.side === 'hold' ? table[name].role : '',
        ]),
      );
    const today = {
      UNETLoader: 'diffusion',
      CheckpointLoaderSimple: 'diffusion',
      CLIPLoader: 'textEncoder',
      DualCLIPLoader: 'textEncoder',
      TripleCLIPLoader: 'textEncoder',
      QuadrupleCLIPLoader: 'textEncoder',
      VAELoader: 'vae',
      UpscaleModelLoader: 'upscaler',
      OnartCutout: 'cutout',
    };
    expect(held(today)).toEqual(today);
  });

  it('has a slot of the held node for every output of every held loader', async () => {
    const { specs } = await loadEngineObjectInfo();
    const table = loaderTableOf({ specs });
    const widest = Math.max(
      ...Object.entries(table)
        .filter(([, row]) => row.side === 'hold')
        .map(([name]) => specs[name]?.output.length ?? 0),
    );
    expect(widest).toBeLessThanOrEqual(specs.OnartHeld?.output.length ?? 0);
  });
});
