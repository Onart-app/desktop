import { LOCAL_MAKER, ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { ggufBytes } from '../../llm-runtime/testing/index.ts';
import { localIdOf, readLocalGguf, readLocalHeader } from './local-file.ts';
import { reasonOf } from './cause.ts';
import { judgeLocal } from './local-model.ts';

import type { FileSignature, TemplateEntry } from '@onart/contracts';
import type { LocalDraft } from './local-model.ts';

const hex = (text: string): string =>
  Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0');
const sig = (name: string): FileSignature => ({ exact: hex(name), names: hex(`n${name}`) });

const urlOf = (name: string): string =>
  `https://huggingface.co/acme/${name}/resolve/${'a'.repeat(40)}/${name}.safetensors`;

/** A reason as a judgement carries it: the text and the code. */
const why = (
  ...args: Parameters<typeof reasonOf>
): { reason: string; cause: ReturnType<typeof reasonOf>['cause'] } => {
  const { text, cause } = reasonOf(...args);
  return { reason: text, cause };
};

/** An entry as the judgement reads it: its id, loader folder, signature and numbers; the graph is not looked at. */
const entryOf = (
  id: string,
  folder: 'checkpoints' | 'diffusion_models',
  signature: FileSignature,
  extra: { rank: number; addon?: boolean },
): TemplateEntry => {
  const { rank } = extra;
  const source = (role: string, name: string) => ({
    [role]: {
      folder: role === 'lora' ? 'loras' : folder,
      default: 'a',
      variants: [
        {
          id: 'a',
          label: 'A',
          url: urlOf(name),
          bytes: 10,
          sha256: 'b'.repeat(64),
          origin: 'official',
        },
      ],
    },
  });
  const role = folder === 'checkpoints' ? 'checkpoint' : 'diffusion';
  const manifest = ManifestSchema.parse({
    id,
    version: '2.0.0',
    label: id.toUpperCase(),
    engine: 'comfy',
    license: { name: 'MIT', commercial: 'yes' },
    modes: { t2i: { label: 'Text' } },
    features: { negative: true, transparent: false, seed: true },
    defaults: { steps: 30, cfg: 5, sampler: 'euler', scheduler: 'simple' },
    profiles: {
      sketch: { label: 'S', longSide: 512, steps: 10 },
      standard: { label: 'M', longSide: 1024, steps: 20 },
      detail: { label: 'L', longSide: 1536, steps: 30 },
    },
    sources: {
      ...source(role, id),
      ...(extra.addon === true ? source('lora', `${id}-lora`) : {}),
    },
    catalog: {
      source: 'adapter',
      maker: 'Acme',
      description: 'x',
      rank,
      defaultsSource: 'template',
      roles: {
        [role]: folder === 'checkpoints' ? 'checkpoint' : 'diffusion',
        ...(extra.addon === true ? { lora: 'addon' } : {}),
      },
      signature,
    },
  });
  const files = Object.fromEntries(
    Object.keys(manifest.sources ?? {}).map((one) => [one, { node: '1', input: one }]),
  );
  return {
    manifest,
    graph: {},
    bindings: { output: '9', size: [], files, model: { node: '1', output: 0 } },
    graphSha256: 'c'.repeat(64),
  } as unknown as TemplateEntry;
};

const GENERIC = entryOf('generic', 'checkpoints', sig('x'), { rank: 0 });
const ENTRIES = [
  entryOf('sdxl', 'checkpoints', sig('sdxl'), { rank: 40 }),
  entryOf('flux-dev', 'diffusion_models', sig('flux'), { rank: 20 }),
  entryOf('flux-dev-lora', 'diffusion_models', sig('flux'), { rank: 10, addon: true }),
  entryOf('wan', 'checkpoints', sig('wan'), { rank: 30 }),
];

type Over = Partial<Omit<LocalDraft, 'read'>> & {
  signature?: FileSignature;
  read?: LocalDraft['read'];
};

const draft = ({ signature, read, ...rest }: Over): LocalDraft => ({
  id: 'local-x-00000000',
  folder: 'checkpoints',
  file: 'mine.safetensors',
  bytes: 5,
  sha256: 'd'.repeat(64),
  read: read ?? {
    kind: 'tensors',
    shape: rest.folder === 'diffusion_models' ? 'bare' : 'whole',
    ...(signature === undefined ? {} : { signature }),
  },
  ...rest,
});

const judge = (over: Over, chosen?: string, twoFolders = false, waiting: FileSignature[] = []) =>
  judgeLocal(draft(over), { entries: ENTRIES, generic: GENERIC, chosen, waiting }, twoFolders);

/** A safetensors header of the tensors `shapes` names, as a file's first bytes parse to. */
const headerOf = (shapes: Readonly<Record<string, readonly number[]>>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(shapes).map(([key, shape]) => [
      key,
      { dtype: 'F16', shape, data_offsets: [0, 0] },
    ]),
  );

/** A file of `shapes` in `folder`, read the way a scan reads it. */
const fileOf = (
  shapes: Readonly<Record<string, readonly number[]>>,
  folder: LocalDraft['folder'],
): Over => ({
  folder,
  read: readLocalHeader(headerOf(shapes)),
});

describe('a whole checkpoint', () => {
  it('runs on its family’s entry with the file swapped in, the family’s version kept', () => {
    const verdict = judge({ signature: sig('sdxl') });
    const manifest = verdict.entry?.manifest;
    expect(verdict).toMatchObject({ familyFrom: 'file', family: 'sdxl' });
    expect(manifest).toMatchObject({ id: 'local-x-00000000', version: '2.0.0' });
    expect(manifest?.catalog).toMatchObject({
      source: 'local',
      family: 'sdxl',
      maker: LOCAL_MAKER,
    });
    expect(manifest?.sources?.checkpoint?.variants).toEqual([
      {
        id: 'local',
        label: 'Own',
        file: 'mine.safetensors',
        bytes: 5,
        sha256: 'd'.repeat(64),
        origin: 'local',
      },
    ]);
    expect(manifest?.license.commercial).toBe('unknown');
  });

  it('runs on the generic graph with the numbers of a bare family it matches, the lowest rank without a LoRA fixed in', () => {
    const verdict = judge({ signature: sig('flux') });
    expect(verdict).toMatchObject({ familyFrom: 'file', family: 'flux-dev' });
    expect(verdict.entry?.manifest.defaults).toMatchObject({ steps: 30, cfg: 5, sampler: 'euler' });
    expect(Object.keys(verdict.entry?.manifest.sources ?? {})).toEqual(['checkpoint']);
  });

  it('runs on the generic graph with no family when nothing matches, sized by its cross-attention', () => {
    const block = (at: number) => [
      `model.diffusion_model.b${String(at)}.weight`,
      { dtype: 'F16', shape: [2, 2] },
    ];
    const read = readLocalHeader({
      'model.diffusion_model.a.attn2.to_k.weight': { dtype: 'F16', shape: [8, 768] },
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(block)),
      'first_stage_model.w': { dtype: 'F16', shape: [1] },
      'cond_stage_model.w': { dtype: 'F16', shape: [1] },
    });
    const verdict = judge({ read });
    expect(verdict).toMatchObject({ familyFrom: 'none' });
    expect(verdict.family).toBeUndefined();
    expect(verdict.entry?.manifest.profiles.standard.longSide).toBe(512);
  });

  it('takes the family the user chose, and `generic`; a choice naming nothing reads as none', () => {
    expect(judge({ signature: sig('zzz') }, 'sdxl')).toMatchObject({
      familyFrom: 'chosen',
      family: 'sdxl',
    });
    expect(judge({ signature: sig('sdxl') }, 'generic')).toMatchObject({ familyFrom: 'chosen' });
    expect(judge({ signature: sig('zzz') }, 'gone')).toMatchObject({ familyFrom: 'none' });
  });

  it.each([
    ['a bare file', { read: { kind: 'tensors', shape: 'bare' } }, why('bare-in-checkpoints')],
    ['half a model', { read: { kind: 'tensors', shape: 'half' } }, why('half')],
    ['a shard', { file: 'm-00001-of-00002.safetensors' }, why('shard')],
    ['a LoRA', { read: { kind: 'tensors', lora: true } }, why('lora')],
    ['a gguf', { file: 'm.gguf', read: { kind: 'gguf' } }, why('engine-update')],
  ] as const)('has a reason, not a graph, for %s', (_name, over, reason) => {
    expect(judge(over as Over)).toMatchObject(reason);
    expect(judge(over as Over).entry).toBeUndefined();
  });

  it('runs a file with no header on the generic graph', () => {
    expect(judge({ file: 'old.ckpt', read: { kind: 'headerless' } })).toMatchObject({
      familyFrom: 'none',
    });
  });
});

describe('a bare file in diffusion_models', () => {
  const bare = (signature?: FileSignature): Over => ({
    folder: 'diffusion_models',
    ...(signature === undefined ? {} : { signature }),
  });

  it('runs on its family’s bare entry, the default the lowest rank with no LoRA fixed in', () => {
    const verdict = judge(bare(sig('flux')));
    expect(verdict).toMatchObject({ familyFrom: 'file', family: 'flux-dev' });
    expect(verdict.candidates).toEqual(['flux-dev-lora', 'flux-dev']);
    expect(Object.keys(verdict.entry?.manifest.sources ?? {})).toEqual(['diffusion']);
  });

  it('says its family has no separate encoders when only a checkpoint entry has its shape', () => {
    expect(judge(bare(sig('sdxl')))).toMatchObject(why('needs-parts'));
  });

  it('waits for the user’s press when only the key names match, then runs on the entry he chose', () => {
    const like: FileSignature = { exact: 'e'.repeat(64), names: sig('flux').names };
    expect(judge(bare(like))).toMatchObject({
      ...why('similar', { label: 'FLUX-DEV' }),
      similar: 'flux-dev',
    });
    expect(judge(bare(like), 'flux-dev')).toMatchObject({
      familyFrom: 'chosen',
      family: 'flux-dev',
    });
  });

  it('has no family to run on when nothing matches, and offers the bare entries', () => {
    const verdict = judge(bare(sig('nothing')));
    expect(verdict).toMatchObject(why('unread'));
    expect(verdict.candidates).toEqual(['flux-dev-lora', 'flux-dev']);
  });

  it('reads a name found in two folders as a reason, never a model', () => {
    expect(judge(bare(sig('flux')), undefined, true)).toMatchObject({
      ...why('two-folders'),
    });
  });
});

describe('what a file is before its family', () => {
  const FLUX_PART = { 'double_blocks.0.img_attn.qkv.weight': [9216, 3072] };

  it('runs on the entry whose `exact` signature the header holds, whatever shape it has', () => {
    const bare = { kind: 'tensors', shape: 'bare', signature: sig('sdxl') } as const;
    expect(judge({ read: bare })).toMatchObject({ family: 'sdxl', familyFrom: 'file' });
    expect(judge({ read: { ...bare, shape: 'half' } }).entry).toBeDefined();
    // with no such entry the shape decides, as before
    expect(judge({ read: { ...bare, signature: sig('none') } })).toMatchObject({
      ...why('bare-in-checkpoints'),
    });
  });

  it.each([
    [
      'a text encoder',
      {
        'encoder.block.0.layer.0.SelfAttention.q.weight': [4096, 4096],
        'shared.weight': [32128, 4096],
      },
      'encoder',
    ],
    [
      'a VAE',
      { 'decoder.conv_in.weight': [512, 16, 3, 3], 'encoder.conv_in.weight': [128, 3, 3, 3] },
      'vae',
    ],
    [
      'a ControlNet',
      {
        'controlnet_blocks.0.weight': [3072, 3072],
        'double_blocks.0.img_attn.qkv.weight': [9216, 3072],
      },
      'controlnet',
    ],
  ] as const)('says %s is a part of a model, with no family to choose', (_name, shapes, what) => {
    for (const folder of ['checkpoints', 'diffusion_models'] as const) {
      const verdict = judge(fileOf(shapes, folder));
      expect(verdict).toMatchObject({ ...why('part', { part: what }), refusal: 'part' });
      expect(verdict.candidates).toEqual([]);
      expect(verdict.entry).toBeUndefined();
    }
  });

  it('says a quant layout the engine has no loader for is a format, with no family to choose', () => {
    const verdict = judge(
      fileOf(
        { 'double_blocks.0.img_attn.qkv._weight_qdata': [9216, 3072], 'img_in.weight': [3072, 64] },
        'diffusion_models',
      ),
    );
    expect(verdict).toMatchObject({ ...why('foreign'), refusal: 'format' });
    expect(verdict.candidates).toEqual([]);
  });

  it('says the engine must be updated for a file of a family whose template waits for it', () => {
    const own = fileOf(FLUX_PART, 'diffusion_models');
    const waiting = own.read?.signature;
    expect(judge(own)).toMatchObject(why('unread'));
    expect(judge(own, undefined, false, waiting === undefined ? [] : [waiting])).toMatchObject({
      ...why('engine-update'),
      refusal: 'engine',
    });
  });

  it('reads a GGUF by its tensor infos: the family of the original, though it waits for the engine', () => {
    const original = fileOf(FLUX_PART, 'diffusion_models');
    const flux = entryOf('flux-own', 'diffusion_models', original.read?.signature ?? sig('x'), {
      rank: 5,
    });
    const gguf = readLocalGguf(
      ggufBytes([['general.architecture', { str: 'flux' }]], {
        tensors: [{ name: 'double_blocks.0.img_attn.qkv.weight', dims: [3072, 9216] }],
      }),
    );
    expect(gguf).toMatchObject({ kind: 'gguf', signature: original.read?.signature });
    const verdict = judgeLocal(draft({ file: 'm.gguf', folder: 'diffusion_models', read: gguf }), {
      entries: [flux],
      generic: GENERIC,
      chosen: undefined,
    });
    expect(verdict).toMatchObject({
      ...why('engine-update'),
      family: 'flux-own',
      familyFrom: 'file',
    });
  });
});

describe('a GGUF file when the engine has the pack', () => {
  const flux = sig('flux');
  const gguf = (
    shape: 'bare' | 'whole',
    signature: FileSignature | undefined,
    folder = 'diffusion_models',
  ) =>
    draft({
      file: 'm.GGUF',
      folder: folder as LocalDraft['folder'],
      read: { kind: 'gguf', shape, ...(signature === undefined ? {} : { signature }) },
    });
  const on = (one: LocalDraft, gguf?: boolean) =>
    judgeLocal(one, {
      entries: ENTRIES,
      generic: GENERIC,
      chosen: undefined,
      ...(gguf === undefined ? {} : { gguf }),
    });

  it('runs as a bare file of its family, and reads as it did without the pack when the flag is false or absent', () => {
    expect(on(gguf('bare', flux), true)).toMatchObject({ family: 'flux-dev', familyFrom: 'file' });
    expect(on(gguf('bare', flux), true).entry).toBeDefined();
    for (const flag of [false, undefined]) {
      const verdict = on(gguf('bare', flux), flag);
      expect(verdict).toMatchObject({
        ...why('engine-update'),
        refusal: 'engine',
        family: 'flux-dev',
      });
      expect(verdict.entry).toBeUndefined();
    }
  });

  it('keeps its refusal for a whole checkpoint, a file in checkpoints and a family with no bare entry', () => {
    for (const one of [
      gguf('whole', sig('sdxl')),
      gguf('bare', flux, 'checkpoints'),
      gguf('bare', sig('wan')),
      gguf('bare', undefined),
    ]) {
      const verdict = on(one, true);
      expect(verdict).toMatchObject({ ...why('engine-update'), refusal: 'engine' });
      expect(verdict.entry).toBeUndefined();
    }
  });
});

describe('the id of a local model', () => {
  it('keeps through a move between folders of one loader and changes with a rename, within the id length', () => {
    const file = {
      folder: 'diffusion_models' as const,
      file: 'Sub\\My Fine Tune (v2).safetensors',
      bytes: 123,
    };
    expect(localIdOf(file)).toMatch(/^local-my-fine-tune-v2-[0-9a-f]{8}$/);
    expect(localIdOf({ ...file, file: 'other.safetensors' })).not.toBe(localIdOf(file));
    expect(
      localIdOf({ ...file, file: `${'x'.repeat(200)}.safetensors` }).length,
    ).toBeLessThanOrEqual(64);
    expect(localIdOf({ ...file, file: '日本語.safetensors' })).toMatch(/^local-model-[0-9a-f]{8}$/);
  });
});
