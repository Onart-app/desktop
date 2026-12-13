import { GGUF_TWINS, LOCAL_MAKER } from '@onart/contracts';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { TEMPLATE_ENTRIES, loadEngineObjectInfo } from '@onart/comfy-template';
import { LOCAL_SCAN_INTERVAL_MS, readFileHeader, withSignature } from '@onart/core';
import { ggufBytes } from '@onart/core/testing';
import { makeEntryStore } from '@onart/infra';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { runtimeLayout } from './runtime-layout.ts';
import { engineSetup, sandboxThread, worldHolder } from './testing/studio-world.ts';
import { startFakeHf } from './testing/fake-hf.ts';
import { noGpu } from './testing/no-gpu.ts';
import { safetensorsBytes } from './testing/safetensors.ts';

import type { DiffusionEntry } from '@onart/contracts';
import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';

// A model file the user drops in his folders is a model of its own row, with its family read from its header: a whole
// checkpoint runs on its family's graph, a bare file on the entry it matches (its encoders still to fetch), a file that is no model shows why,
// and none of them can be deleted. The templates index is offline: the catalog serves the shipped entries, two of them made to carry the
// signatures of the made-up headers below.

const holder = worldHolder({ prefix: 'local-models-api' });
holder.use();

const tensor = (shape: number[]) => ({ dtype: 'F16', shape, data_offsets: [0, 0] });
const blocks = (prefix: string, key: string) =>
  Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((at) => [`${prefix}${key}${String(at)}.weight`, tensor([2, 2])]),
  );

/** A checkpoint of a made-up UNet family: its diffusion part under the engine's prefix, a VAE and an encoder. */
const WHOLE = {
  ...blocks('model.diffusion_model.', 'unet_block_'),
  'first_stage_model.w': tensor([1]),
  'cond_stage_model.w': tensor([1]),
};
/** A bare diffusion file of a made-up transformer family. */
const BARE = blocks('', 'double_blocks.0.attn_');

const FAMILY_WHOLE = 'sdxl-base';
const FAMILY_BARE = 'flux1-dev';

const signatureOfHeader = (header: unknown) => {
  const read = readFileHeader(header);
  if (read === undefined) {
    throw new Error('the made-up header reads as no model');
  }
  return read.signature;
};

/** The shipped entries, two of which carry the signature of the made-up headers. */
const seed = () =>
  TEMPLATE_ENTRIES.map((entry) =>
    entry.manifest.id === FAMILY_WHOLE
      ? withSignature(entry, signatureOfHeader(WHOLE))
      : entry.manifest.id === FAMILY_BARE
        ? withSignature(entry, signatureOfHeader(BARE))
        : entry,
  );

/** An engine home with the shipped node list, plus the GGUF twin loaders when `pack`, captured for the install it records. */
const engineHomeWith = async (home: string, pack: boolean): Promise<string> => {
  const info = await loadEngineObjectInfo();
  const twins = Object.values(GGUF_TWINS);
  const twinSpecs = Object.fromEntries(
    twins.map((name) => [name, { input: { required: {} }, output: ['MODEL'] }]),
  );
  mkdirSync(home, { recursive: true });
  writeFileSync(
    join(home, 'install.json'),
    JSON.stringify({ comfyui: { commit: 'c'.repeat(40) }, lock: { sha256: 'd'.repeat(64) } }),
  );
  writeFileSync(
    join(home, 'node-list.json'),
    JSON.stringify({
      commit: 'c'.repeat(40),
      lockSha256: 'd'.repeat(64),
      capturedAt: new Date(0).toISOString(),
      list: pack
        ? {
            ...info,
            classes: [...info.classes, ...twins],
            specs: { ...info.specs, ...twinSpecs },
          }
        : info,
    }),
  );
  return home;
};

/** `engineHome`: the folder the studio takes as ComfyUI's home (its node list decides what the engine can run). */
const start = async (engineHome?: string) => {
  const kit = holder.get();
  const base = kit.base();
  const home = join(base, 'models');
  const fake: { engine?: FakeComfyEngine } = {};
  const offline = () => Promise.reject(new Error('offline'));
  // the studio's Hugging Face side talks to the kit's fake host (no repos), never to the real one
  const hf = kit.keep(await startFakeHf({ repos: [], lists: {} }));
  // the scan's clock: it moves only by hand, one interval at a time, so a read finds the scan due without the interval passing
  let at = 0;
  const { client, studio } = await kit.start({
    dataDir: join(base, 'data'),
    modelsHome: home,
    options: {
      now: () => at,
      ...(engineHome === undefined
        ? {}
        : { layout: { ...runtimeLayout(), engineHome: () => engineHome } }),
      gpu: noGpu,
      hub: { fetch: hf.fetch },
      engines: engineSetup({
        onFake: (engine) => {
          fake.engine = engine;
        },
      }),
      templates: {
        source: offline,
        lookup: offline,
        search: offline,
        store: makeEntryStore({ dir: join(base, 'data', 'catalog') }),
        thumb: () => Promise.resolve(undefined),
        seed: seed(),
      },
    },
  });
  const put = (place: string, name: string, content: Buffer): string => {
    const path = join(home, place, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return path;
  };
  const rows = async () =>
    (await client.models.catalog({ filters: { memory: 'all' } })).items.filter(
      (item) => item.local !== undefined,
    );
  /**
   * Holds once `check` does: before each look the clock moves past the scan interval (so a read starts a scan), and while it does not
   * hold the wait is for the studio's next «catalog changed», which every scan and every counted hash ends with.
   */
  const settled = async (check: () => Promise<boolean>): Promise<void> => {
    for (;;) {
      let heard = (): void => undefined;
      const next = new Promise<void>((resolve) => {
        heard = resolve;
      });
      const off = studio.events.subscribe((event) => {
        if (event.type === 'models.catalog-changed') {
          heard();
        }
      });
      at += LOCAL_SCAN_INTERVAL_MS;
      const done = await check().finally(off);
      if (done) {
        return;
      }
      await next;
    }
  };
  return { client, put, rows, settled, engine: () => fake.engine, base };
};

describe('a model file of his own', () => {
  it('is a model of its own row with its family read from the file, runs, and is never deleted as a model; a bare one waits for its encoders; a part shows why', async () => {
    const studio = await start();
    const { client } = studio;
    const whole = studio.put('checkpoints', 'My Finetune.safetensors', safetensorsBytes(WHOLE));
    studio.put('unet', 'bare_flux.safetensors', safetensorsBytes(BARE));
    studio.put('checkpoints', 'part-00001-of-00002.safetensors', safetensorsBytes(WHOLE));

    await studio.settled(async () => (await studio.rows()).length === 3);
    const byFile = async (): Promise<Record<string, DiffusionEntry | undefined>> =>
      Object.fromEntries(
        (await studio.rows()).map((row): [string, DiffusionEntry] => [row.local?.file ?? '', row]),
      );
    const rows = await byFile();

    expect(rows['My Finetune.safetensors']).toMatchObject({
      source: 'local',
      maker: LOCAL_MAKER,
      local: { folder: 'checkpoints', family: FAMILY_WHOLE, familyFrom: 'file' },
    });
    expect(rows['bare_flux.safetensors']).toMatchObject({
      source: 'local',
      local: { folder: 'diffusion_models', family: FAMILY_BARE, familyFrom: 'file' },
    });
    expect(rows['part-00001-of-00002.safetensors']).toMatchObject({
      source: 'local',
      cause: { code: 'shard' },
      bytes: safetensorsBytes(WHOLE).length,
    });

    // the whole file is counted in the background, then it is a model of the panel; the bare one lacks its encoders and the VAE
    const wholeId = rows['My Finetune.safetensors']?.id ?? '';
    await studio.settled(async () =>
      (await client.models.list()).some((model) => model.id === wholeId),
    );
    const listed = (await client.models.list()).map((model) => model.id);
    expect(listed).not.toContain(rows['bare_flux.safetensors']?.id);
    expect((await byFile())['bare_flux.safetensors']?.installed).toBe('partial');
    expect((await client.models.list({ missing: true })).map((model) => model.id)).toContain(
      rows['bare_flux.safetensors']?.id,
    );

    const { project, thread } = await sandboxThread(client, 'local');
    const { turnId } = await client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: wholeId,
      mode: 't2i',
      profile: 'sketch',
      prompt: 'a lighthouse',
      seeds: [3],
    });
    await waitFor(async () => {
      const jobs = await client.jobs.list({ turnId });
      return jobs.length > 0 && jobs.every((job) => job.state === 'done');
    }, 'the job to end');
    expect(JSON.stringify(studio.engine()?.graphs.at(-1))).toContain('My Finetune.safetensors');

    // a file of his own goes, as a model or as a file, only on his act and only to a Recycle Bin, and this studio has none: it is
    // refused before anything moves, and the file stays where he put it
    const target = (await client.models.files({ models: [wholeId] }))[0]?.files[0];
    await expect(client.models.delete({ id: wholeId })).rejects.toMatchObject({
      data: { reason: 'recycle-off' },
    });
    await expect(
      client.models.deleteFile({
        model: wholeId,
        root: dirname(dirname(whole)),
        path: 'checkpoints/My Finetune.safetensors',
        force: true,
      }),
    ).rejects.toMatchObject({ data: { reason: 'recycle-off' } });
    expect(existsSync(whole)).toBe(true);
    expect(target?.variant?.origin).toBe('local');
  });

  it('a GGUF file of the bare family waits for the engine update at a home without the GGUF pack, and is a model that runs at one with it', async () => {
    const gguf = ggufBytes([['general.architecture', { str: 'flux' }]], {
      tensors: Object.keys(BARE).map((name) => ({ name, dims: [2, 2] })),
    });
    const base = holder.get().base();
    const without = await start(await engineHomeWith(join(base, 'without'), false));
    without.put('diffusion_models', 'flux_Q4_0.gguf', Buffer.from(gguf));
    await without.settled(async () => (await without.rows()).length === 1);
    expect((await without.rows())[0]?.cause).toEqual({ code: 'engine-update' });
    const waiting = (await without.rows())[0]?.id;
    expect((await without.client.models.list()).map((model) => model.id)).not.toContain(waiting);
    await holder.get().stopStudios();

    const withPack = await start(await engineHomeWith(join(base, 'with'), true));
    await withPack.settled(async () => (await withPack.rows()).length === 1);
    // a bare file is a model that runs, its encoders still to fetch: it lists among the models that lack parts
    await withPack.settled(async () => (await withPack.rows())[0]?.cause === undefined);
    const [row] = await withPack.rows();
    expect(row?.local).toMatchObject({ family: FAMILY_BARE, familyFrom: 'file' });
    expect(
      (await withPack.client.models.list({ missing: true })).map((model) => model.id),
    ).toContain(row?.id);
  });

  it('runs on the family the user chose for a file nothing matches, live, and forgets the choice when it is cleared', async () => {
    const studio = await start();
    const { client } = studio;
    studio.put(
      'diffusion_models',
      'unknown_family.safetensors',
      safetensorsBytes(blocks('', 'other_')),
    );

    await studio.settled(async () => (await studio.rows()).length === 1);
    const [row] = await studio.rows();
    expect(row).toMatchObject({ cause: { code: 'unread' }, local: { familyFrom: 'none' } });
    expect(row?.local?.candidates).toContain(FAMILY_BARE);

    await client.settings.set({ models: { families: { [row?.id ?? '']: FAMILY_BARE } } });
    // the file now has a graph: its hash is counted in the background, then it is a model
    await studio.settled(async () => (await studio.rows())[0]?.unbuilt === undefined);
    const chosen = (await studio.rows())[0];
    expect(chosen?.local).toMatchObject({ familyFrom: 'chosen', family: FAMILY_BARE });

    await client.settings.set({ models: { families: { [row?.id ?? '']: null } } });
    expect((await studio.rows())[0]?.cause).toEqual({ code: 'unread' });
  });
});
