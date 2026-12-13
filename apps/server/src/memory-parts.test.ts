import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadEngineObjectInfo, TEMPLATE_ADAPTERS } from '@onart/comfy-template';
import { JobIdSchema, loaderTableOf, roleVariant, variantFileName } from '@onart/contracts';
import { buildPostProcessJob, makeHeldGraph } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { makePartBuilders } from './memory-parts.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { EnginePostJob, PostProcessHelper } from '@onart/contracts';

type PartBuildersDeps = Parameters<typeof makePartBuilders>[0];
import type { EnginePart } from '@onart/core';

const MIB = 1024 * 1024;

const flux = TEMPLATE_ADAPTERS.find((adapter) => adapter.manifest.id === 'flux1-dev');
if (flux === undefined) {
  throw new Error('FLUX dev is not among the template adapters');
}

/** The parts FLUX dev's graph loads: the diffusion model, ONE dual loader for `textEncoder` and `textEncoder2`, the VAE. */
const FLUX_PARTS: EnginePart[] = [
  { key: 'diffusion:0000000000000001', role: 'diffusion', class: 'UNETLoader' },
  { key: 'textEncoder:0000000000000002', role: 'textEncoder', class: 'DualCLIPLoader' },
  { key: 'vae:0000000000000003', role: 'vae', class: 'VAELoader' },
];

/** The parts the engine names for each post-processing kind. */
const PROCEDURE_PARTS: Record<string, EnginePart[]> = {
  cutout: [{ key: 'cutout:0000000000000004', role: 'cutout', class: 'OnartCutout' }],
  'upscale-2048': [
    { key: 'upscaler:0000000000000005', role: 'upscaler', class: 'UpscaleModelLoader' },
  ],
};

/** The part builders over FLUX dev (or `adapter`) with the variants given and the encoders `onCpu`, on an engine that runs on the GPU. */
const buildersFor = (
  variants: Record<string, string> = {},
  {
    adapter = flux,
    parts = FLUX_PARTS,
    onCpu = {},
    procedures = PROCEDURE_PARTS,
  }: {
    adapter?: typeof flux;
    parts?: EnginePart[];
    onCpu?: Record<string, 'cpu'>;
    procedures?: Record<string, EnginePart[]>;
  } = {},
) =>
  makePartBuilders({
    bridge: { noteParts: (_kind: string, parts: readonly EnginePart[]) => parts },
    adapters: { get: () => adapter, list: () => [adapter] },
    setup: {
      registry: {
        get: () => ({
          usesGpu: true,
          engine: { parts: (job: { kind: string }) => procedures[job.kind] ?? [] },
        }),
      },
    },
    settings: {
      config: () => ({
        devices: { textEncoder: onCpu },
        queue: { idleFreeMinutes: 5, idleStopMinutes: 30 },
      }),
    },
    modelParts: () => parts,
    modelPartsOnGpu: () => parts.map((part) => ({ ...part, key: part.key.replace(/.$/, 'f') })),
    chosenVariants: () => variants,
    measures: { of: () => undefined, remeasure: () => Promise.resolve() },
    running: () => undefined,
  } as unknown as Parameters<typeof makePartBuilders>[0]);

/** The file name of a role's chosen variant, as the engine's loader lists it. */
const fileOf = (adapter: typeof flux, role: string, variant?: string): string =>
  variantFileName(roleVariant(adapter.manifest, role, variant));

/** The bytes of the chosen variant of a role, in MiB. */
const mibOf = (adapter: typeof flux, role: string, variant?: string): number =>
  roleVariant(adapter.manifest, role, variant).bytes / MIB;

/** The size the builders give the one part `part` of `adapter`, chosen as `variants`. */
const sizeOf = (
  adapter: typeof flux,
  part: Omit<EnginePart, 'key'>,
  variants: Record<string, string> = {},
) =>
  buildersFor(variants, {
    adapter,
    parts: [{ key: 'diffusion:0000000000000009', ...part }],
  }).chosenOf(adapter.manifest.id)[0];

describe('the size of a model part', () => {
  it('adds the files a loader reads, each in its chosen variant', () => {
    const encoderOf = (variants: Record<string, string>) =>
      sizeOf(
        flux,
        {
          role: 'textEncoder',
          class: 'DualCLIPLoader',
          file: `${fileOf(flux, 'textEncoder')}, ${fileOf(flux, 'textEncoder2', variants.textEncoder2)}`,
        },
        variants,
      );

    expect(encoderOf({})).toMatchObject({
      sizeFrom: 'file',
      sizeMb: Math.ceil(mibOf(flux, 'textEncoder') + mibOf(flux, 'textEncoder2')),
    });
    expect(encoderOf({ textEncoder2: 'fp8_e4m3fn_scaled' })?.sizeMb).toBe(
      Math.ceil(mibOf(flux, 'textEncoder') + mibOf(flux, 'textEncoder2', 'fp8_e4m3fn_scaled')),
    );
  });

  it('gives a checkpoint, a role named otherwise than its part, the checkpoint file’s bytes', () => {
    const sdxl = TEMPLATE_ADAPTERS.find((adapter) => adapter.manifest.id === 'sdxl-base') ?? flux;
    expect(
      sizeOf(sdxl, {
        role: 'diffusion',
        class: 'CheckpointLoaderSimple',
        file: fileOf(sdxl, 'checkpoint'),
      }),
    ).toMatchObject({ sizeFrom: 'file', sizeMb: Math.ceil(mibOf(sdxl, 'checkpoint')) });
  });

  it('gives each of two loaders of one role its own file, not the sum of both', () => {
    expect(
      sizeOf(flux, {
        role: 'textEncoder',
        class: 'CLIPLoader',
        file: fileOf(flux, 'textEncoder2'),
      }),
    ).toMatchObject({ sizeMb: Math.ceil(mibOf(flux, 'textEncoder2')) });
    expect(
      sizeOf(flux, { role: 'textEncoder', class: 'CLIPLoader', file: fileOf(flux, 'textEncoder') }),
    ).toMatchObject({ sizeMb: Math.ceil(mibOf(flux, 'textEncoder')) });
  });

  it('finds a file the engine lists under its collision folder, and keeps the estimate for one the manifest does not source', () => {
    const sources = flux.manifest.sources ?? {};
    const vae = sources.vae;
    if (vae === undefined) throw new Error('FLUX dev has no vae source');
    const inFolder: typeof flux = {
      ...flux,
      manifest: {
        ...flux.manifest,
        sources: { ...sources, vae: { ...vae, folder: 'vae/owner__repo' } },
      },
    };
    expect(
      sizeOf(inFolder, {
        role: 'vae',
        class: 'VAELoader',
        file: `owner__repo\\${fileOf(flux, 'vae')}`,
      }),
    ).toMatchObject({ sizeFrom: 'file', sizeMb: Math.ceil(mibOf(flux, 'vae')) });
    expect(
      sizeOf(flux, { role: 'vae', class: 'VAELoader', file: 'elsewhere.safetensors' }),
    ).toMatchObject({ sizeFrom: 'estimate', sizeMb: null });
  });

  it('keeps Qwen’s three parts at the sizes their roles gave', () => {
    const qwen = qwenImage21Adapter;
    for (const [role, partRole, loader] of [
      ['diffusion', 'diffusion', 'UNETLoader'],
      ['textEncoder', 'textEncoder', 'CLIPLoader'],
      ['vae', 'vae', 'VAELoader'],
    ] as const) {
      expect(
        sizeOf(qwen, { role: partRole, class: loader, file: fileOf(qwen, role) })?.sizeMb,
      ).toBe(Math.ceil(mibOf(qwen, role)));
    }
  });
});

describe('the parts of a procedure', () => {
  it('rests the cut-out in RAM, its one place, and leaves the upscaler on the GPU', () => {
    const builders = buildersFor();

    expect(builders.postProcessParts('cutout', 'flux1-dev').map((part) => part.device)).toEqual([
      'cpu',
    ]);
    expect(
      builders.postProcessParts('upscale-2048', 'flux1-dev').map((part) => part.device),
    ).toEqual(['gpu']);
  });

  it.each([
    ['OnartNobgCutout', 'cpu'],
    // a stock cut-out loader has a patcher a hold can place: it is placed like a model
    ['LoadBackgroundRemovalModel', 'gpu'],
  ])('places a cut-out of the class %s as its loader row says: %s', (cls, device) => {
    const procedures = { cutout: [{ key: 'cutout:0000000000000004', role: 'cutout', class: cls }] };
    const builders = buildersFor({}, { procedures });

    expect(builders.postProcessParts('cutout', 'flux1-dev').map((part) => part.device)).toEqual([
      device,
    ]);
  });
});

describe('the parts of a hand-placed pick', () => {
  /** The parts a post-processing job loads, keyed as the engine keys them (its node list, its graph). */
  const enginePartsOf = async () => {
    const graphs = makeHeldGraph(loaderTableOf(await loadEngineObjectInfo()));
    return (job: EnginePostJob): EnginePart[] => graphs.partsOf(buildPostProcessJob(job).payload);
  };
  /** A job of `kind` on `helper`, as a press hands it to the engine. */
  const jobOn = (kind: 'cutout' | 'upscale', helper: PostProcessHelper): EnginePostJob => ({
    jobId: JobIdSchema.parse('job_aaaaaaaaaa'),
    kind,
    input: { name: `${'1'.repeat(64)}.png`, sha256: '1'.repeat(64), source: '' },
    source: { width: 512, height: 512 },
    target: { width: 1024, height: 1024 },
    helper,
  });
  /** The helper a press stores for the file `sub/x.safetensors`. */
  const pressed = (runner: PostProcessHelper['runner']): PostProcessHelper => ({
    file: 'sub/x.safetensors',
    runner,
    name: 'x',
    sha256: '2'.repeat(64),
  });

  it('is the part a job on the pick loads, one row for both upscales, sized by its file, a BiRefNet on the GPU', async () => {
    const root = mkdtempSync(join(tmpdir(), 'pick-parts-'));
    try {
      for (const [folder, bytes] of [
        ['background_removal', 3 * MIB + 1],
        ['upscale_models', 2 * MIB],
      ] as const) {
        mkdirSync(join(root, folder, 'sub'), { recursive: true });
        writeFileSync(join(root, folder, 'sub', 'x.safetensors'), Buffer.alloc(bytes));
      }
      const partsOf = await enginePartsOf();
      const builders = makePartBuilders({
        bridge: { noteParts: (_kind: string, parts: readonly EnginePart[]) => parts },
        adapters: { get: () => flux, list: () => [flux] },
        setup: { registry: { get: () => ({ usesGpu: true, engine: { parts: partsOf } }) } },
        settings: {
          config: () => ({
            devices: {},
            queue: { idleFreeMinutes: 5, idleStopMinutes: 30 },
            helpers: { cutout: 'sub\\x.safetensors', upscaler: 'sub/x.safetensors' },
            paths: { models: root },
          }),
        },
        modelParts: () => [],
        modelPartsOnGpu: () => [],
        chosenVariants: () => ({}),
        measures: { of: () => undefined, remeasure: () => Promise.resolve() },
        running: () => undefined,
      } as unknown as Parameters<typeof makePartBuilders>[0]);

      const [cutout] = builders.postProcessParts('cutout', 'flux1-dev');
      expect(cutout).toMatchObject({ device: 'gpu', sizeMb: 4, sizeFrom: 'file' });
      expect(cutout?.spec.key).toBe(partsOf(jobOn('cutout', pressed('birefnet')))[0]?.key);
      const upscale = builders.postProcessParts('upscale', 'flux1-dev');
      expect(builders.postProcessParts('upscale-2048', 'flux1-dev')).toEqual(upscale);
      expect(upscale).toMatchObject([{ device: 'gpu', sizeMb: 2, sizeFrom: 'file' }]);
      expect(upscale[0]?.spec.key).toBe(partsOf(jobOn('upscale', pressed('upscale')))[0]?.key);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the cut-out part with nothing picked', () => {
  const FEYNOBG_FILE = 'hf/feyninc/FeyNobg/model.safetensors';
  const buildersOver = async (running: PartBuildersDeps['running'], usesGpu = true) => {
    const graphs = makeHeldGraph(loaderTableOf(await loadEngineObjectInfo()));
    const partsOf = (job: EnginePostJob): EnginePart[] =>
      graphs.partsOf(buildPostProcessJob(job).payload);
    const builders = makePartBuilders({
      bridge: { noteParts: (_kind: string, parts: readonly EnginePart[]) => parts },
      adapters: { get: () => flux, list: () => [flux] },
      setup: { registry: { get: () => ({ usesGpu, engine: { parts: partsOf } }) } },
      settings: {
        config: () => ({ devices: {}, queue: { idleFreeMinutes: 5, idleStopMinutes: 30 } }),
      },
      modelParts: () => [],
      modelPartsOnGpu: () => [],
      chosenVariants: () => ({}),
      measures: { of: () => undefined, remeasure: () => Promise.resolve() },
      running,
    } as unknown as Parameters<typeof makePartBuilders>[0]);
    return { builders, partsOf };
  };

  it('is the crown a cut-out would run, named by the catalog and keyed as its job keys it', async () => {
    const { builders, partsOf } = await buildersOver((kind) =>
      kind === 'cutout'
        ? {
            name: 'FeyNobg',
            chosen: {
              helper: { file: FEYNOBG_FILE, runner: 'nobg', name: 'FeyNobg' },
              bytes: 1007 * MIB,
            },
          }
        : undefined,
    );

    const parts = builders.postProcessParts('cutout', 'flux1-dev');

    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ name: 'FeyNobg', sizeMb: 1007, sizeFrom: 'file' });
    const job: PostProcessHelper = {
      file: FEYNOBG_FILE,
      runner: 'nobg',
      name: 'FeyNobg',
      sha256: '3'.repeat(64),
    };
    expect(parts[0]?.spec.key).toBe(
      partsOf({
        jobId: JobIdSchema.parse('job_aaaaaaaaaa'),
        kind: 'cutout',
        input: { name: `${'1'.repeat(64)}.png`, sha256: '1'.repeat(64), source: '' },
        source: { width: 512, height: 512 },
        target: { width: 1024, height: 1024 },
        helper: job,
      })[0]?.key,
    );
  });

  it('is no part on an engine that loads weights when no model is picked or installed: no press would run', async () => {
    const { builders } = await buildersOver((kind) =>
      kind === 'cutout' ? { name: 'InSPyReNet', noDefault: true } : undefined,
    );

    expect(builders.postProcessParts('cutout', 'flux1-dev')).toEqual([]);
  });

  it('is the default graph, named by its catalog row, on an engine that loads no weights', async () => {
    const { builders } = await buildersOver(
      (kind) => (kind === 'cutout' ? { name: 'InSPyReNet', noDefault: true } : undefined),
      false,
    );

    const parts = builders.postProcessParts('cutout', 'flux1-dev');

    expect(parts.map((part) => part.name)).toEqual(['InSPyReNet']);
  });

  it('names the part of a helper a job carries by the helper, though our node names no file, and remembers the name by key', async () => {
    const { builders } = await buildersOver(() => undefined);
    const carried = {
      helper: { file: 'ckpt_base.pth', runner: 'inspyrenet' as const, name: 'InSPyReNet base' },
    };

    const [part] = builders.postProcessParts('cutout', 'flux1-dev', carried);

    expect(part?.name).toBe('InSPyReNet base');
    expect(builders.nameOfKey(part?.spec.key ?? 'cutout:none')).toBe('InSPyReNet base');
  });
});

describe('the parts of a SeedVR2 pick', () => {
  /** The upscale's parts over the SeedVR2 3B pick placed in a scratch models folder, on the engine's real graphs. */
  const seedvr2Parts = async () => {
    const root = mkdtempSync(join(tmpdir(), 'seedvr2-parts-'));
    try {
      mkdirSync(join(root, 'diffusion_models'), { recursive: true });
      writeFileSync(
        join(root, 'diffusion_models', 'seedvr2_3b_int8_convrot.safetensors'),
        Buffer.alloc(3 * MIB + 1),
      );
      const graphs = makeHeldGraph(loaderTableOf(await loadEngineObjectInfo()));
      const builders = makePartBuilders({
        bridge: { noteParts: (_kind: string, parts: readonly EnginePart[]) => parts },
        adapters: { get: () => flux, list: () => [flux] },
        setup: {
          registry: {
            get: () => ({
              usesGpu: true,
              engine: {
                parts: (job: EnginePostJob) => graphs.partsOf(buildPostProcessJob(job).payload),
              },
            }),
          },
        },
        settings: {
          config: () => ({
            devices: {},
            queue: { idleFreeMinutes: 5, idleStopMinutes: 30 },
            memory: { autoLoad: { diffusion: false, aux: true, llm: false } },
            helpers: { upscaler: 'seedvr2_3b_int8_convrot.safetensors' },
            paths: { models: root },
          }),
        },
        modelParts: () => [],
        modelPartsOnGpu: () => [],
        chosenVariants: () => ({}),
        measures: { of: () => undefined, remeasure: () => Promise.resolve() },
        running: () => undefined,
      } as unknown as Parameters<typeof makePartBuilders>[0]);

      return builders.postProcessParts('upscale', 'flux1-dev');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('sizes each part from its own file among the two and follows the aux «Автоматично», not the diffusion one', async () => {
    const parts = await seedvr2Parts();
    expect(parts.map((part) => [part.spec.role, part.sizeMb, part.auto])).toEqual([
      ['diffusion', 4, true],
      ['vae', Math.ceil(501_324_814 / MIB), true],
    ]);
  });

  it('marks its VAE a part of the diffusion model’s row, and the diffusion model a row of its own', async () => {
    const parts = await seedvr2Parts();
    const primaryKey = parts.find((part) => part.spec.role === 'diffusion')?.spec.key ?? 'none';
    expect(parts.map((part) => [part.spec.role, part.partOf])).toEqual([
      ['diffusion', undefined],
      ['vae', primaryKey],
    ]);
  });
});

describe('the text encoder that may compute on the processor', () => {
  const QWEN = qwenImage21Adapter.manifest.id;
  const QWEN_PARTS: EnginePart[] = [
    { key: 'textEncoder:0000000000000006', role: 'textEncoder', class: 'CLIPLoader' },
  ];
  const encoderOf = (textEncoder: string, onCpu: Record<string, 'cpu'>) =>
    buildersFor(
      { textEncoder },
      { adapter: qwenImage21Adapter, parts: QWEN_PARTS, onCpu },
    ).chosenOf(QWEN)[0];

  it('is marked by the variant in use alone (the manifest’s `cpu`), and computes there only while the setting says cpu too', () => {
    expect(encoderOf('int8_convrot', {})).toMatchObject({
      cpuAllowed: true,
      device: 'gpu',
      gpuKey: 'textEncoder:0000000000000006',
    });
    // on the processor its key differs: the one on the video card comes from the graph with no placement
    expect(encoderOf('int8_convrot', { [QWEN]: 'cpu' })).toMatchObject({
      cpuAllowed: true,
      device: 'cpu',
      gpuKey: 'textEncoder:000000000000000f',
    });
    // a stored cpu entry of a variant that cannot is ignored
    expect(encoderOf('bf16', { [QWEN]: 'cpu' })).toMatchObject({
      cpuAllowed: false,
      device: 'gpu',
    });
  });
});
