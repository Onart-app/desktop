import { describe, expect, it } from 'vitest';

import { catalogManifest } from '../../diffusion-hub/testing/index.ts';
import { makeMemoryLoraHashCache, makeMemoryModelFiles } from '../../testing/index.ts';
import { makeModelCatalog } from './model-catalog.ts';
import { busyKeys, diffusionInventory, llmInventory, loraInventory } from './deletion-inventory.ts';
import { fileKey, planDeletion } from '../domain/deletion.ts';
import { modelTargets } from '../domain/targets.ts';

import type { InventoryPart } from './deletion-inventory.ts';
import type { DeletionInventory } from '../domain/deletion.ts';
import type { ModelRoot } from './ports.ts';
import type { Manifest, ModelFileRef } from '@onart/contracts';

// The dependency tables: FLUX dev, schnell and Krea share an encoder and a VAE; deleting one must never break another.

const MIB = 1024 * 1024;
const OWN: ModelRoot = { path: 'E:\\Models', readOnly: false };
const DESKTOP: ModelRoot = { path: 'C:\\Desktop\\models', readOnly: true };

/** Three models of one family: each its own weights, all three the encoder and the VAE of the first. */
const family = (): Manifest[] => {
  const dev = catalogManifest({ id: 'flux-dev', variants: [{ id: 'bf16', mib: 4 }] });
  const share = (id: string): Manifest => {
    const own = catalogManifest({ id, variants: [{ id: 'bf16', mib: 4 }] });
    return {
      ...own,
      sources: { ...own.sources, textEncoder: dev.sources?.textEncoder, vae: dev.sources?.vae },
    } as Manifest;
  };
  return [dev, share('flux-schnell'), share('flux-krea')];
};

const SHA_TE = 'e'.repeat(64);

/** What is on disk at the start: every file of `ids` in `root`, plus the shared encoder and VAE. */
const disk = (ids: readonly string[], root: ModelRoot = OWN) => {
  const files = makeMemoryModelFiles();
  const put = (folder: string, name: string, mib: number, sha256: string): void => {
    files.put(`${root.path}\\${folder}\\${name}`, { sizeBytes: mib * MIB, sha256 });
  };
  put('text_encoders', 'flux-dev_te.safetensors', 1024, SHA_TE);
  put('vae', 'flux-dev_vae.safetensors', 256, SHA_TE);
  for (const id of ids) {
    put('diffusion_models', `${id}_bf16.safetensors`, 4, '1'.repeat(64));
  }
  return files;
};

const inventoryOf = async (
  manifests: Manifest[],
  files: ReturnType<typeof makeMemoryModelFiles>,
  roots: ModelRoot[] = [OWN],
  queued: ModelFileRef[] = [],
): Promise<InventoryPart> => {
  const catalog = makeModelCatalog({
    files,
    hashes: makeMemoryLoraHashCache(),
    roots: () => roots,
  });
  return diffusionInventory(manifests, await catalog.check(modelTargets(manifests, [])), queued);
};

const whole = (part: InventoryPart, busy: string[] = []): DeletionInventory => ({
  ...part,
  busy: new Set(busy),
  active: new Set(),
});

const names = (files: readonly { name: string }[]): string[] =>
  files.map((file) => file.name).sort();

describe('planDeletion — «Дифузія»', () => {
  it('removes the weights of a model and keeps the encoder and VAE while another model has its weights', async () => {
    const part = await inventoryOf(family(), disk(['flux-dev', 'flux-schnell']));
    const plan = planDeletion({ model: 'flux-dev' }, whole(part));
    expect(names(plan.remove)).toEqual(['flux-dev_bf16.safetensors']);
    expect(plan.keep.map(({ file, why, by }) => [file.name, why, by])).toEqual([
      ['flux-dev_te.safetensors', 'shared', ['flux-schnell']],
      ['flux-dev_vae.safetensors', 'shared', ['flux-schnell']],
    ]);
  });

  it('removes the shared files with the last model that has weights, and a model holding only the shared files is no user', async () => {
    const manifests = family();
    const last = await inventoryOf(manifests, disk(['flux-schnell']));
    expect(names(planDeletion({ model: 'flux-schnell' }, whole(last)).remove)).toEqual([
      'flux-dev_te.safetensors',
      'flux-dev_vae.safetensors',
      'flux-schnell_bf16.safetensors',
    ]);
    // dev and krea hold only the shared files here: deleting schnell is not stopped by them
    const noUser = await inventoryOf(manifests, disk(['flux-krea']));
    expect(planDeletion({ model: 'flux-krea' }, whole(noUser)).keep).toEqual([]);
  });

  it('deleting one model never leaves another incomplete', async () => {
    const manifests = family();
    const ids = ['flux-dev', 'flux-schnell', 'flux-krea'];
    for (const target of ids) {
      const part = await inventoryOf(manifests, disk(ids));
      const removed = new Set(
        planDeletion({ model: target }, whole(part)).remove.map((f) => f.key),
      );
      for (const other of part.models.filter((model) => model.id !== target)) {
        expect(
          other.files.filter((key) => removed.has(key)),
          `${target} breaks ${other.id}`,
        ).toEqual([]);
      }
    }
  });

  it('never deletes a file the user placed himself, in a writable root, by model or by file, forced or not', async () => {
    const [dev] = family();
    const base = catalogManifest({ id: 'local-mine', variants: [{ id: 'bf16', mib: 4 }] });
    const mine = {
      ...base,
      catalog: { ...base.catalog, source: 'local' },
      sources: {
        ...base.sources,
        diffusion: {
          folder: 'diffusion_models',
          default: 'local',
          variants: [
            {
              id: 'local',
              label: 'Свій',
              file: 'mine.safetensors',
              bytes: 4 * MIB,
              sha256: '1'.repeat(64),
              origin: 'local',
            },
          ],
        },
        textEncoder: dev?.sources?.textEncoder,
        vae: dev?.sources?.vae,
      },
    } as Manifest;
    const files = disk([]);
    files.put('E:\\Models\\diffusion_models\\mine.safetensors', {
      sizeBytes: 4 * MIB,
      sha256: '1'.repeat(64),
    });
    const part = await inventoryOf([mine], files);
    const file = part.files.find((one) => one.name === 'mine.safetensors');

    const whole_ = planDeletion({ model: 'local-mine' }, whole(part));
    const forced = planDeletion(
      { model: 'local-mine', file: file?.key ?? '', force: true },
      whole(part),
    );

    // the family's roles (the encoder and the VAE) are downloads and go by their own rows, never with his file
    expect(whole_.remove).toEqual([]);
    expect(forced.remove).toEqual([]);
    expect(forced.keep.map((entry) => entry.why)).toEqual(['not-ours']);
  });

  it('never touches a read-only root, a hand-placed file or a file with a foreign hash', async () => {
    const [dev] = family();
    const manifests = dev === undefined ? [] : [dev];
    const readOnly = await inventoryOf(manifests, disk(['flux-dev'], DESKTOP), [DESKTOP, OWN]);
    const plan = planDeletion({ model: 'flux-dev' }, whole(readOnly));
    expect(plan.remove).toEqual([]);
    expect(new Set(plan.keep.map((entry) => entry.why))).toEqual(new Set(['read-only']));

    const foreign = disk([]);
    foreign.put('E:\\Models\\diffusion_models\\flux-dev_bf16.safetensors', {
      sizeBytes: 4 * MIB,
      sha256: 'f'.repeat(64),
    });
    const part = await inventoryOf(manifests, foreign);
    const other = planDeletion({ model: 'flux-dev' }, whole(part));
    expect(
      names(other.keep.filter((entry) => entry.why === 'not-ours').map((e) => e.file)),
    ).toEqual(['flux-dev_bf16.safetensors']);
    expect(names(other.remove)).not.toContain('flux-dev_bf16.safetensors');
  });

  it('refuses while a job needs a file that would go, not for one that stays', async () => {
    const part = await inventoryOf(family(), disk(['flux-dev', 'flux-schnell']));
    const needs = (sha: string) => ({
      shas: new Set([sha]),
      loraNames: new Set<string>(),
      postprocess: new Set<string>(),
      models: new Set<string>(),
    });
    const weights = busyKeys(part, needs('1'.repeat(64)));
    expect(planDeletion({ model: 'flux-dev' }, whole(part, [...weights])).refused).toBe('busy');
    // a job that loads the shared encoder only holds a file that stays
    const shared = busyKeys(part, needs(SHA_TE));
    expect(planDeletion({ model: 'flux-dev' }, whole(part, [...shared])).refused).toBeUndefined();
  });

  it('deletes one file of a model unless another installed model needs it; force removes it and names who breaks', async () => {
    const part = await inventoryOf(family(), disk(['flux-dev', 'flux-schnell']));
    const encoder = fileKey(OWN.path, 'text_encoders/flux-dev_te.safetensors');
    const weights = fileKey(OWN.path, 'diffusion_models/flux-dev_bf16.safetensors');
    expect(planDeletion({ file: weights, model: 'flux-dev' }, whole(part)).remove).toHaveLength(1);
    expect(planDeletion({ file: encoder, model: 'flux-dev' }, whole(part))).toMatchObject({
      remove: [],
      keep: [{ why: 'shared' }],
    });
    const forced = planDeletion({ file: encoder, model: 'flux-dev', force: true }, whole(part));
    expect(names(forced.remove)).toEqual(['flux-dev_te.safetensors']);
    expect([...forced.broken].sort()).toEqual(['flux-dev', 'flux-schnell']);
  });

  it('keeps the encoder and VAE for a model whose download is queued, and refuses that model itself', async () => {
    const files = disk(['flux-dev']);
    const part = await inventoryOf(
      family(),
      files,
      [OWN],
      [{ target: 'flux-schnell', role: 'diffusion', variant: 'bf16' }],
    );
    const plan = planDeletion({ model: 'flux-dev' }, whole(part));
    expect(names(plan.remove)).toEqual(['flux-dev_bf16.safetensors']);
    expect(plan.keep.map(({ file, why, by }) => [file.name, why, by])).toEqual([
      ['flux-dev_te.safetensors', 'shared', ['flux-schnell']],
      ['flux-dev_vae.safetensors', 'shared', ['flux-schnell']],
    ]);
    // the queued model is never deleted under its download, whatever is on disk of it; its folder is one a prune leaves
    expect(planDeletion({ model: 'flux-schnell' }, whole(part)).refused).toBe('downloading');
    expect(part.writing).toEqual(['diffusion_models']);
  });

  it('refuses a file only while that file is on the chain, never for another file of its model', async () => {
    // schnell's weights are on disk and queued again (a re-download); its encoder and VAE are not on the chain
    const part = await inventoryOf(
      family(),
      disk(['flux-dev', 'flux-schnell']),
      [OWN],
      [{ target: 'flux-schnell', role: 'diffusion', variant: 'bf16' }],
    );
    const own = (name: string, folder: string) =>
      planDeletion(
        { file: fileKey(OWN.path, `${folder}/${name}`), model: 'flux-schnell', force: true },
        whole(part),
      );
    expect(own('flux-schnell_bf16.safetensors', 'diffusion_models').refused).toBe('downloading');
    const other = own('flux-dev_te.safetensors', 'text_encoders');
    expect(other.refused).toBeUndefined();
    expect(names(other.remove)).toEqual(['flux-dev_te.safetensors']);
  });

  it('keeps a shared file in the row of a model that is not installed while another one needs it', async () => {
    // dev has no weights on disk, schnell does: dev's «Файли» shows the shared encoder, schnell is its only user
    const part = await inventoryOf(family(), disk(['flux-schnell']));
    const encoder = fileKey(OWN.path, 'text_encoders/flux-dev_te.safetensors');
    const plan = planDeletion({ file: encoder, model: 'flux-dev' }, whole(part));
    expect(plan).toMatchObject({ remove: [], broken: [], keep: [{ why: 'shared' }] });
  });
});

const LLM_ROOT = 'E:\\Models';
const gguf = (id: string, sha256: string, repo?: string, pairSha256?: string) => ({
  id,
  root: LLM_ROOT,
  readOnly: false,
  bytes: 10,
  projector: id.includes('mmproj') ? (true as const) : undefined,
  sha256,
  origin: repo === undefined ? undefined : { repo, pairSha256 },
});

describe('planDeletion — «LLM»', () => {
  const MM = 'm'.repeat(64);
  const disks = [
    gguf('hf/o/r/model-Q4.gguf', 'a'.repeat(64), 'o/r', MM),
    gguf('hf/o/r/model-Q8.gguf', 'b'.repeat(64), 'o/r', MM),
    gguf('hf/o/r/mmproj-F16.gguf', MM, 'o/r'),
    gguf('Qwen3.5-4B-Q6_K.gguf', 'c'.repeat(64), 'unsloth/Qwen3.5-4B-GGUF'),
  ];
  const inventory = (active: readonly string[] = []): DeletionInventory => ({
    ...llmInventory(disks),
    busy: new Set(),
    active: new Set(active),
  });

  it('keeps the projector while another quant pairs it and removes it with the last one', () => {
    const first = planDeletion({ model: 'hf/o/r/model-Q4.gguf' }, inventory());
    expect(names(first.remove)).toEqual(['hf/o/r/model-Q4.gguf']);
    expect(first.keep.map((entry) => [entry.file.name, entry.why, entry.by])).toEqual([
      ['hf/o/r/mmproj-F16.gguf', 'shared', ['model-Q8.gguf']],
    ]);
    const lone = llmInventory(disks.filter((disk) => !disk.id.includes('Q8')));
    const last = planDeletion(
      { model: 'hf/o/r/model-Q4.gguf' },
      { ...lone, busy: new Set(), active: new Set() },
    );
    expect(names(last.remove)).toEqual(['hf/o/r/mmproj-F16.gguf', 'hf/o/r/model-Q4.gguf']);
  });

  it('keeps the projector for a quant that is queued beside it, and refuses a queued id', () => {
    const lone = llmInventory(
      disks.filter((disk) => !disk.id.includes('Q8')),
      ['hf/o/r/model-Q8.gguf'],
    );
    const whole2 = { ...lone, busy: new Set<string>(), active: new Set<string>() };
    const plan = planDeletion({ model: 'hf/o/r/model-Q4.gguf' }, whole2);
    expect(names(plan.remove)).toEqual(['hf/o/r/model-Q4.gguf']);
    expect(plan.keep.map((entry) => [entry.file.name, entry.by])).toEqual([
      ['hf/o/r/mmproj-F16.gguf', ['model-Q8.gguf']],
    ]);
    expect(planDeletion({ model: 'hf/o/r/model-Q8.gguf' }, whole2).refused).toBe('downloading');
    expect(lone.writing).toEqual(['llm/hf/o/r']);
  });

  it('stops a one-file delete only for the file that is on the chain, not for its sibling', () => {
    const lone = llmInventory(
      disks.filter((disk) => !disk.id.includes('Q8')),
      ['hf/o/r/model-Q4.gguf'],
    );
    const queued = { ...lone, busy: new Set<string>(), active: new Set<string>() };
    const key = (name: string): string => lone.files.find((file) => file.name === name)?.key ?? '';
    const delFile = (name: string) =>
      planDeletion({ file: key(name), model: 'hf/o/r/model-Q4.gguf' }, queued);

    expect(delFile('hf/o/r/model-Q4.gguf').refused).toBe('downloading');
    const projector = delFile('hf/o/r/mmproj-F16.gguf');
    expect(projector.refused).toBeUndefined();
    expect(names(projector.remove)).toEqual(['hf/o/r/mmproj-F16.gguf']);
  });

  it('takes every part of a split quant as one model standing on its first part', () => {
    const parts = [
      gguf('hf/o/s/big-Q4_K_M-00001-of-00002.gguf', '1'.repeat(64), 'o/s'),
      gguf('hf/o/s/big-Q4_K_M-00002-of-00002.gguf', '2'.repeat(64), 'o/s'),
    ];
    const split = { ...llmInventory(parts), busy: new Set<string>(), active: new Set<string>() };

    expect(split.models.map((model) => model.id)).toEqual([
      'hf/o/s/big-Q4_K_M-00001-of-00002.gguf',
    ]);
    expect(
      names(planDeletion({ model: 'hf/o/s/big-Q4_K_M-00001-of-00002.gguf' }, split).remove),
    ).toEqual(['hf/o/s/big-Q4_K_M-00001-of-00002.gguf', 'hf/o/s/big-Q4_K_M-00002-of-00002.gguf']);
  });

  it('leaves a hand-placed file alone even when a seeded origin matches its hash', () => {
    const plan = planDeletion({ model: 'Qwen3.5-4B-Q6_K.gguf' }, inventory());
    expect(plan.remove).toEqual([]);
    expect(plan.keep.map((entry) => entry.why)).toEqual(['not-ours']);
  });

  it("refuses the helper's active model", () => {
    const keys =
      llmInventory(disks).models.find((model) => model.id.endsWith('Q4.gguf'))?.files ?? [];
    expect(planDeletion({ model: 'hf/o/r/model-Q4.gguf' }, inventory(keys)).refused).toBe(
      'active-llm',
    );
  });
});

describe('planDeletion — «LoRA»', () => {
  const part = loraInventory([
    {
      name: 'hf\\o\\r\\a.safetensors',
      root: 'E:\\Models',
      readOnly: false,
      bytes: 5,
      sha256: 'a'.repeat(64),
      originRepo: 'o/r',
    },
    {
      name: 'mine.safetensors',
      root: 'E:\\Models',
      readOnly: false,
      bytes: 5,
      sha256: 'b'.repeat(64),
    },
    {
      name: 'hf\\o\\r\\c.safetensors',
      root: 'C:\\Desktop\\models',
      readOnly: true,
      bytes: 5,
      sha256: 'c'.repeat(64),
      originRepo: 'o/r',
    },
  ]);
  const whole3 = (busy: string[] = []) => ({
    ...part,
    busy: new Set(busy),
    active: new Set<string>(),
  });

  it('deletes a downloaded LoRA, and only that', () => {
    expect(names(planDeletion({ model: 'hf\\o\\r\\a.safetensors' }, whole3()).remove)).toEqual([
      'hf\\o\\r\\a.safetensors',
    ]);
    expect(planDeletion({ model: 'mine.safetensors' }, whole3()).keep[0]?.why).toBe('not-ours');
    expect(planDeletion({ model: 'hf\\o\\r\\c.safetensors' }, whole3()).keep[0]?.why).toBe(
      'read-only',
    );
  });

  it('refuses a LoRA whose file is queued, and leaves the folder it writes into', () => {
    const LORA_A = 'hf\\o\\r\\sub\\a.safetensors';
    const queued = loraInventory([], [LORA_A]);
    const plan = planDeletion({ model: LORA_A }, { ...queued, busy: new Set(), active: new Set() });
    expect(plan.refused).toBe('downloading');
    expect(queued.writing).toEqual(['loras/hf/o/r/sub']);
  });

  it('refuses while a queued job names it', () => {
    const busy = busyKeys(part, {
      shas: new Set(),
      loraNames: new Set(['hf/o/r/a.safetensors']),
      postprocess: new Set(),
      models: new Set(),
    });
    expect(planDeletion({ model: 'hf\\o\\r\\a.safetensors' }, whole3([...busy])).refused).toBe(
      'busy',
    );
  });
});
