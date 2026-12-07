import { roleVariant, variantFileName } from '@onart/contracts';
import { POSTPROCESS_MODELS } from '@onart/infra';
import { describe, expect, it } from 'vitest';

import { makeMissingFiles } from './missing-files.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { Manifest } from '@onart/contracts';

const MODEL = 'qwen-image-2.1';
const MANIFEST: Manifest = qwenImage21Adapter.manifest;
const CHOSEN = {
  diffusion: { variant: 'int4_convrot', sha256: 'a'.repeat(64) },
  vae: { variant: 'bf16', sha256: 'b'.repeat(64) },
};

/** The size the manifest gives a chosen variant. */
const bytesOf = (role: string, variant: string): number =>
  roleVariant(MANIFEST, role, variant).bytes;

/** `makeMissingFiles` over roots that hold the given `[root, file name, size]` triples. */
const guard = (held: readonly (readonly [string, string, number])[], roots = ['A', 'B']) =>
  makeMissingFiles({
    locate: (root, folder, name) => {
      const found = held.find(([where, file]) => where === root && file === name);
      return Promise.resolve(
        found === undefined
          ? undefined
          : { folder, path: `${root}\\${name}`, sizeBytes: found[2], mtimeMs: 0 },
      );
    },
    roots: () => roots.map((path) => ({ path, readOnly: false })),
    manifestOf: (model) => (model === MODEL ? MANIFEST : undefined),
  });

const nameOf = (role: string, variant: string): string => {
  return variantFileName(roleVariant(MANIFEST, role, variant));
};

describe('makeMissingFiles (the submit guard)', () => {
  it('names every chosen file that is absent, and counts a copy of the wrong size as missing', async () => {
    const diffusion = nameOf('diffusion', 'int4_convrot');
    const vae = nameOf('vae', 'bf16');

    const missing = await guard([['A', vae, bytesOf('vae', 'bf16') - 1]])(MODEL, CHOSEN);
    expect(missing).toEqual([
      { role: 'diffusion', variant: 'int4_convrot', name: diffusion },
      { role: 'vae', variant: 'bf16', name: vae },
    ]);

    expect(
      await guard([
        ['B', diffusion, bytesOf('diffusion', 'int4_convrot')],
        ['A', vae, bytesOf('vae', 'bf16')],
      ])(MODEL, CHOSEN),
    ).toEqual([]);
  });

  it('lets the first root that holds a file of that name decide, as the engine loads the first copy it finds', async () => {
    const vae = nameOf('vae', 'bf16');
    const files = { vae: CHOSEN.vae };

    const damagedFirst = guard([
      ['A', vae, 1],
      ['B', vae, bytesOf('vae', 'bf16')],
    ]);
    expect(await damagedFirst(MODEL, files)).toEqual([{ role: 'vae', variant: 'bf16', name: vae }]);
  });

  it('asks nothing of an unknown model or a role the manifest does not list', async () => {
    const guarded = guard([]);

    expect(await guarded('nobody', CHOSEN)).toEqual([]);
    expect(await guarded(MODEL, { unlisted: { variant: 'x', sha256: 'c'.repeat(64) } })).toEqual(
      [],
    );
  });

  it('looks for a procedure’s own file when its kind is asked as the model, with no variant', async () => {
    const [remacri] = POSTPROCESS_MODELS;
    if (remacri === undefined) throw new Error('the studio lists no post-processing file');
    const whole = [['B', remacri.file, remacri.source.bytes]] as const;

    expect(await guard([])(remacri.kind, {})).toEqual([{ role: remacri.kind, name: remacri.file }]);
    expect(await guard([['B', remacri.file, 1]])(remacri.kind, {})).toHaveLength(1);
    expect(await guard(whole)(remacri.kind, {})).toEqual([]);
  });
});
