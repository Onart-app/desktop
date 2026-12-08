import { PRODUCT_NAME } from '@onart/contracts';
import { w } from '../../shared/i18n/index.ts';
import { describe, expect, it } from 'vitest';

import { activeOfEvent, downloadFeedOf } from '../../entities/downloads/index.ts';
import { groupWords } from '../../entities/model-files/index.ts';
import { gib, INT8, missingTargets, presentIn, QWEN } from '../../testing/models-studio.ts';
import {
  fileCount,
  formatFileSize,
  formatPercent,
  formatProgress,
} from '../../shared/lib/index.ts';
import { downloadRows, downloadsTip } from './downloads-labels.ts';

import type { DownloadContext } from './downloads-labels.ts';
import type {
  ActiveDownload,
  DownloadLeftover,
  FailedDownload,
  ModelDownloadEvent,
  ModelTargetFiles,
} from '@onart/contracts';

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

const progress = {
  received: 0,
  total: 300 * MIB,
  percent: 0,
  run: { received: 0, total: 300 * MIB, percent: 0 },
};

const model = (
  extra: Partial<Extract<ActiveDownload, { catalog: 'models' }>> = {},
): ActiveDownload => ({
  catalog: 'models',
  target: 'qwen-image-2.1',
  role: 'diffusion',
  name: 'Switch Node',
  state: 'downloading',
  received: 4.2 * GIB,
  total: 13.3 * GIB,
  percent: 31,
  run: { received: 4.2 * GIB, total: 13.3 * GIB, percent: 31 },
  ...extra,
});

const lora = (
  extra: Partial<Extract<ActiveDownload, { catalog: 'loras' | 'llm' }>> = {},
): ActiveDownload => ({
  catalog: 'loras',
  repo: 'acme/anime-detail',
  path: 'anime-detail.safetensors',
  name: 'hf\\acme\\anime-detail\\anime-detail.safetensors',
  state: 'queued',
  ...progress,
  ...extra,
});

const helper = (id: `${'upscaler' | 'cutout' | 'preview-decoder'}:${string}`, title?: string) =>
  ({
    catalog: 'helpers',
    id,
    name: 'ckpt_base.pth',
    state: 'queued',
    ...progress,
    ...(title === undefined ? {} : { title }),
  }) as ActiveDownload;

const context: DownloadContext = {
  names: { 'qwen-image-2.1': 'Qwen-Image 2.1' },
  rate: null,
  stalled: false,
  canCancel: true,
  canStopActs: true,
  open: new Set<string>(),
  failed: [],
  leftovers: [],
};

/** The names of the rows of a queue, in the order of the list. */
const namesOf = (files: ActiveDownload[], extra: Partial<DownloadContext> = {}): string[] =>
  downloadRows(files, { ...context, ...extra }).map((row) => row.name);

describe('the names of the downloads list', () => {
  it('names a model by the studio’s name for it, else the list’s, else a fixed name for a post-processing model, else its id', () => {
    const rows = namesOf(
      [
        model(),
        model({ modelName: 'Fresh Model', target: 'fresh' }),
        model({ modelName: 'Studio Name', target: 'both' }),
        model({ target: 'upscale-2048' }),
        model({ target: 'preview-decoder' }),
        model({ target: 'mystery' }),
      ],
      { names: { 'qwen-image-2.1': 'Qwen-Image 2.1', both: 'List Name' } },
    );

    expect(rows).toEqual([
      'Qwen-Image 2.1',
      'Fresh Model',
      'Studio Name',
      w().common.upscale,
      w().web.shared.lib.engineWords.previewDecoderName,
      'mystery',
    ]);
  });

  it('names a helper model by its title and the word of its kind', () => {
    expect(
      namesOf([
        helper('cutout:ckpt_base.pth', 'InSPyReNet base'),
        helper('upscaler:4x.pth', '4x Remacri'),
      ]),
    ).toEqual([
      `InSPyReNet base, ${w().common.cutout.toLowerCase()}`,
      `4x Remacri, ${w().common.upscale.toLowerCase()}`,
    ]);
  });

  it('names the model a LoRA is for by the studio’s name for it, else the list’s, and by its id only when neither knows it', () => {
    const rows = namesOf(
      [
        lora({
          title: 'one',
          repo: 'acme/one',
          model: 'being-downloaded',
          modelName: 'Fresh Model',
        }),
        lora({ title: 'two', repo: 'acme/two', model: 'qwen-image-2.1' }),
        lora({ title: 'three', repo: 'acme/three', model: 'mystery' }),
        lora({ title: 'four', repo: 'acme/four' }),
      ],
      { names: { 'qwen-image-2.1': 'Qwen-Image 2.1', 'being-downloaded': 'Stale Name' } },
    );

    expect(rows[0]).toMatch(/^one, LoRA \S+ Fresh Model$/);
    expect(rows[1]).toMatch(/^two, LoRA \S+ Qwen-Image 2\.1$/);
    expect(rows[2]).toMatch(/^three, LoRA \S+ mystery$/);
    expect(rows[3]).toBe('four, LoRA');
  });

  it('names an assistant by its title and its kind’s word', () => {
    expect(namesOf([lora({ catalog: 'llm', title: 'Qwen3-VL 8B' })])).toEqual([
      `Qwen3-VL 8B, ${w().common.assistant.toLowerCase()}`,
    ]);
  });

  it('falls back to a repo’s last segment and a helper’s id without a title, and never to a node class or a file’s stem', () => {
    const rows = namesOf([
      model({ name: 'ckpt_base' }),
      lora({ model: 'qwen-image-2.1', name: 'ckpt_base' }),
      lora({ catalog: 'llm', repo: 'acme/Qwen3-GGUF', name: 'folder/ckpt_base.gguf' }),
      helper('cutout:ckpt_base.pth'),
    ]);

    expect(rows).toHaveLength(4);
    expect(rows[0]).toBe('Qwen-Image 2.1');
    expect(rows[1]).toMatch(/^anime-detail, LoRA /);
    expect(rows[2]).toMatch(/^Qwen3-GGUF, /);
    // a helper model without a title is told by its id
    expect(rows[3]).toMatch(/^cutout:ckpt_base\.pth, /);
    expect(rows.slice(0, 3).some((name) => name.includes('ckpt_base'))).toBe(false);
  });

  const failedFile = (role: string): Extract<FailedDownload, { catalog: 'models' }> => ({
    catalog: 'models',
    target: 'qwen-image-2.1',
    role,
    name: 'Switch Node',
    received: 0,
    total: GIB,
    error: { reason: 'low-disk', message: 'ENOSPC' },
  });

  it('names a failed or stopped file of a model by the model and the role’s word, the model alone for its own file or a role with no word', () => {
    const names = downloadRows([], {
      ...context,
      failed: [failedFile('textEncoder'), failedFile('diffusion'), failedFile('mystery')],
      leftovers: [{ ...failedFile('vae'), received: GIB }],
    }).map((row) => row.name);

    expect(names).toEqual([
      `Qwen-Image 2.1, ${w().common.textEncoder.toLowerCase()}`,
      'Qwen-Image 2.1',
      'Qwen-Image 2.1',
      'Qwen-Image 2.1, VAE',
    ]);
  });

  it('names a file inside an unfolded model by its role’s word, and by the model’s name when the role has none', () => {
    const files = [
      model(),
      model({ role: 'textEncoder', state: 'queued', received: 0, total: GIB }),
      model({ role: 'mystery', state: 'queued', received: 0, total: GIB }),
    ];
    const shut = downloadRows(files, context);
    const open = downloadRows(files, { ...context, open: new Set([shut[0]?.key ?? '']) });

    expect(shut[0]).toMatchObject({ fold: 'shut', children: [] });
    expect(open[0]?.children.map((row) => row.name)).toEqual([
      expect.stringMatching(/^\S+$/),
      w().common.textEncoder,
      'Qwen-Image 2.1',
    ]);
  });
});

describe('the rows of the downloads list', () => {
  const leftover = (extra: Partial<DownloadLeftover> = {}): DownloadLeftover =>
    ({
      catalog: 'models',
      target: 'qwen-image-2.1',
      role: 'diffusion',
      name: 'Switch Node',
      received: 5.3 * GIB,
      total: 13.6 * GIB,
      ...extra,
    }) as DownloadLeftover;

  it('stands the running owner first, then the queued ones in the chain’s order, the failures, the stopped ones; the running row has the bar and the speed', () => {
    const failed: FailedDownload = {
      catalog: 'llm',
      repo: 'acme/m-GGUF',
      path: 'm.gguf',
      name: 'm.gguf',
      received: 0,
      total: GIB,
      error: { reason: 'low-disk', message: 'ENOSPC' },
    };
    const rows = downloadRows([lora(), model()], {
      ...context,
      rate: 48 * MIB,
      failed: [failed],
      leftovers: [leftover()],
    });

    expect(rows.map((row) => row.kind)).toEqual(['running', 'queued', 'failed', 'stopped']);
    expect(rows[0]).toMatchObject({
      bar: 0.31,
      facts: ['31%', formatProgress(4.2 * GIB, 13.3 * GIB), '48MB/s'],
    });
    expect(rows.slice(1).every((row) => row.bar === null)).toBe(true);
  });

  it('says an owner’s figure as the studio gives it (`run`), whatever bytes its files hold and whatever the session counted', () => {
    const whole = { received: 9 * GIB, total: 10 * GIB, percent: 90 };
    const rows = [
      model({ role: 'vae', received: 1 * GIB, total: 2 * GIB, run: whole }),
      lora({ state: 'downloading', received: 1 * GIB, total: 2 * GIB, run: whole }),
    ].map((file) => downloadRows([file], context)[0]);

    for (const row of rows) {
      expect(row?.facts[0]).toBe(formatPercent(90));
      expect(row?.facts[1]).toBe(formatProgress(9 * GIB, 10 * GIB));
      expect(row?.bar).toBeCloseTo(0.9);
    }
  });

  it('says the same percent as the catalog’s word for a model that downloads some files while others are on disk', () => {
    const event: ModelDownloadEvent = {
      target: QWEN,
      role: 'diffusion',
      variant: INT8,
      name: 'qwen_image_fp8.safetensors',
      state: 'downloading',
      received: gib(4.75),
      total: gib(9.5),
      percent: 50,
      // the studio's figure: the diffusion file and the VAE are on the chain, the text encoder is on disk
      run: { received: gib(4.75), total: gib(9.7), percent: 48 },
    };
    const listed: ModelTargetFiles[] = missingTargets().map((target) => ({
      ...target,
      files: target.files.map((one) => {
        if (one.role === 'textEncoder') {
          return { ...one, status: presentIn(one.name, one.folder) };
        }
        const { received, total, percent, run } = event;
        return one.role === 'diffusion' && one.variant?.id === INT8
          ? { ...one, download: { state: 'downloading' as const, received, total, percent, run } }
          : one;
      }),
    }));
    const feed = downloadFeedOf({
      id: 1,
      type: 'models.download',
      at: '2026-10-28T10:00:00.000Z',
      data: event,
    });

    const active = feed === null ? null : activeOfEvent(feed);
    const row = downloadRows(active === null ? [] : [active], context)[0];

    expect(groupWords(listed, { failures: {} }).get(QWEN)).toBe(row?.facts[0]);
    expect(row?.facts[0]).toBe(formatPercent(48));
  });

  it('draws a stopped file as a row of its own with ↻ and the bin, its whole size when it is known and the bytes alone when it is not', () => {
    const rows = downloadRows([], {
      ...context,
      leftovers: [
        leftover(),
        {
          catalog: 'llm',
          repo: 'acme/m-GGUF',
          path: 'm.gguf',
          name: 'm.gguf',
          received: 5.3 * GIB,
        },
      ],
    });

    expect(rows[0]).toMatchObject({
      kind: 'stopped',
      remove: { icon: 'trash' },
    });
    expect(typeof rows[0]?.retry).toBe('string');
    expect(rows[0]?.facts[1]).toBe(formatProgress(5.3 * GIB, 13.6 * GIB));
    expect(rows[1]?.facts[1]).toBe(formatFileSize(5.3 * GIB));
    expect(rows[1]?.facts).toHaveLength(2);
  });

  it('says why a file failed on its second line, offers no ↻ for a LoRA whose model is unknown, and gives another device no act', () => {
    const failed: FailedDownload = {
      catalog: 'loras',
      repo: 'acme/anime-detail',
      path: 'a.safetensors',
      name: 'a.safetensors',
      received: 0,
      total: GIB,
      error: { reason: 'low-disk', message: 'ENOSPC' },
    };
    const [row] = downloadRows([], { ...context, failed: [failed] });
    const [watched] = downloadRows([], {
      ...context,
      canCancel: false,
      failed: [failed],
      leftovers: [leftover()],
    });

    expect(row?.facts).toHaveLength(2);
    expect(row?.facts[1]).not.toBe('');
    expect(row?.retry).toBeUndefined();
    expect(row?.remove).toMatchObject({ icon: 'close' });
    expect([watched?.retry, watched?.remove, watched?.stop]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('says the speed stands when the bytes stand still, and the speed once it is known', () => {
    const [moving] = downloadRows([model()], { ...context, rate: 48 * MIB });
    const [still] = downloadRows([model()], { ...context, rate: 48 * MIB, stalled: true });

    expect(moving?.facts.at(-1)).toBe('48MB/s');
    expect(still?.facts.at(-1)).not.toBe('48MB/s');
  });
});

type ActFile = Extract<ActiveDownload, { label: unknown }>;

describe('the rows of an act’s files', () => {
  const act = (
    kind: 'update' | 'engine' | 'llama',
    label: ActFile['label'],
    extra: Partial<ActFile> = {},
  ): ActiveDownload => ({
    catalog: kind,
    sha256: label.what.padEnd(64, '0'),
    label,
    name: `${label.what}.bin`,
    state: 'queued',
    ...progress,
    ...extra,
  });
  const words = () => w().web.entities.downloads;

  it('names each file in the user’s words from its label, in the language of the studio', () => {
    const names = namesOf([
      act('update', { what: 'installer', version: '0.8.5' }),
      act('engine', { what: 'comfy' }),
      act('llama', { what: 'llama' }),
    ]);

    expect(names).toEqual([
      words().updateInstaller({ product: PRODUCT_NAME, version: '0.8.5' }),
      words().engineComfy,
      words().llamaBuild,
    ]);
  });

  it('is one row for an act, which says its owner once and unfolds into its files by their own names', () => {
    const files = [
      act('update', { what: 'installer', version: '0.8.5' }),
      act('update', { what: 'kept-installer', version: '0.8.4' }),
    ];
    const shut = downloadRows(files, context);
    const [open] = downloadRows(files, { ...context, open: new Set([shut[0]?.key ?? '']) });

    expect(shut).toHaveLength(1);
    expect(open?.name).toBe(words().updateInstaller({ product: PRODUCT_NAME, version: '0.8.5' }));
    expect(open?.children.map((row) => row.name)).toEqual(['Installer', 'Kept-installer']);
  });

  it('says the act’s run and offers its stop on the PC only', () => {
    const run = { received: 6 * MIB, total: 10 * MIB, percent: 60 };
    const file = act('engine', { what: 'comfy' }, { state: 'downloading', run });
    const [pc] = downloadRows([file], context);
    const [other] = downloadRows([file], { ...context, canStopActs: false });

    expect(pc?.facts[0]).toBe(formatPercent(60));
    expect(typeof pc?.stop).toBe('string');
    expect(other?.stop).toBeUndefined();
  });
});

describe('downloadsTip', () => {
  const totals = { files: 3, received: 0, total: 0, remaining: 7 * 60 * 48 * MIB, percent: 0 };
  const running = (files: number): string =>
    w().web.widgets.cTopBar.downloads.running(fileCount(files));

  it('says how many files, the speed and the time left once the speed is known', () => {
    expect(downloadsTip(totals, 48 * MIB, false)).toBe(`${running(3)} | 48MB/s | ≈ 7m`);
  });

  it('says «стоїть» instead of the speed, and no time left, when the bytes stand still', () => {
    expect(downloadsTip(totals, 48 * MIB, true)).toBe(
      `${running(3)} | ${w().web.widgets.cTopBar.downloads.stalled}`,
    );
  });

  it('says only the count while the speed is unknown', () => {
    expect(downloadsTip({ ...totals, files: 1 }, null, false)).toBe(running(1));
  });

  it('is the name of the icon with nothing to download', () => {
    expect(downloadsTip({ ...totals, files: 0 }, null, false)).toBe(
      w().web.entities.workspace.look.icons.download,
    );
  });
});
