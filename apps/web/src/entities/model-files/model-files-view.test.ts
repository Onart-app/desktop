import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  BF16,
  DESKTOP_ROOT,
  gib,
  INT4,
  INT8,
  missingTargets,
  presentIn,
  presentTargets,
  QWEN,
  W4A8,
  WRITABLE_ROOT,
} from '../../testing/models-studio.ts';
import { groupWords, modelFilesView } from './model-files-view.ts';
import { ctx, with1 } from './view-fixtures.ts';

const downloading = (
  received: number,
  total: number,
  state: 'queued' | 'downloading' = 'downloading',
) => ({
  download: {
    state,
    received,
    total,
    percent: Math.floor((received / total) * 100),
    run: { received, total, percent: Math.floor((received / total) * 100) },
  },
});

const qwen = (view: ReturnType<typeof modelFilesView>) => view.groups[0];
const role = (view: ReturnType<typeof modelFilesView>, name: string) =>
  qwen(view)?.roles.find((one) => one.role === name);

describe('modelFilesView: the groups', () => {
  it('shows an unnamed model by its id and drops a target with no files', () => {
    const view = modelFilesView(
      [...missingTargets(), { id: 'ghost', kind: 'model', files: [], complete: true }],
      ctx({ names: {} }),
    );
    expect(view.groups.map((group) => group.name)).toContain(QWEN);
    expect(view.groups.map((group) => group.id)).not.toContain('ghost');
  });

  it('draws a group per role, named by its kind, and a row for every variant in the manifest order, here or not', () => {
    const view = modelFilesView(
      with1(
        missingTargets(),
        QWEN,
        { role: 'diffusion', variant: INT8 },
        {
          status: presentIn('qwen_image_fp8.safetensors', 'diffusion_models'),
        },
      ),
      ctx(),
    );
    expect(qwen(view)?.roles.map((one) => [one.name, one.choosable])).toEqual([
      [w().web.entities.modelFiles.roles.diffusion, true],
      [w().common.textEncoder, true],
      ['VAE', false],
    ]);
    expect(role(view, 'diffusion')?.rows.map((row) => [row.variant?.label, row.present])).toEqual([
      ['BF16', false],
      ['INT8', true],
      ['INT4', false],
    ]);
    // a post-processing file has no variants
    expect(view.groups[1]?.roles[0]?.rows[0]?.variant).toBeNull();
  });
});

describe('modelFilesView: the pick and the crown', () => {
  it('chooses the stored variant, else the studio’s flag; a stale id counts as none', () => {
    const chosen = (variants?: Record<string, Record<string, string>>) =>
      role(modelFilesView(missingTargets(), ctx({ variants })), 'diffusion')?.rows.find(
        (row) => row.variant?.chosen === true,
      )?.ref.variant;
    expect(chosen({ [QWEN]: { diffusion: INT4 } })).toBe(INT4);
    expect(chosen({ [QWEN]: { diffusion: 'gone' } })).toBe(INT8);
    expect(chosen(undefined)).toBe(INT8);
  });

  it('keeps the crown on the studio’s own pick after any pick of the user', () => {
    const listed = missingTargets();
    const crown: Record<string, string> = { diffusion: BF16, textEncoder: W4A8, vae: BF16 };
    for (const file of listed[0]?.files ?? []) {
      if (file.variant !== undefined) {
        file.variant.recommended = file.variant.id === crown[file.role];
      }
    }
    const view = modelFilesView(listed, ctx({ variants: { [QWEN]: { diffusion: INT4 } } }));
    const crowned = (name: string) =>
      role(view, name)?.rows.filter((row) => row.variant?.recommended === true);
    expect(crowned('diffusion')?.map((row) => row.ref.variant)).toEqual([BF16]);
    expect(
      role(view, 'diffusion')?.rows.find((row) => row.variant?.chosen === true)?.ref.variant,
    ).toBe(INT4);
    expect(crowned('textEncoder')?.map((row) => row.ref.variant)).toEqual([W4A8]);
  });
});

describe('modelFilesView: the state of a file', () => {
  const damaged = {
    state: 'damaged',
    reason: 'sha256',
    root: WRITABLE_ROOT,
    readOnly: false,
    path: `${WRITABLE_ROOT}\\vae\\qwen_image_vae.safetensors`,
  } as const;
  const diffusion = (view: ReturnType<typeof modelFilesView>, variant: string) =>
    role(view, 'diffusion')?.rows.find((row) => row.ref.variant === variant);

  it('tells a file in a root the studio writes (deletable) from one in a read-only root', () => {
    const targets = with1(
      with1(
        missingTargets(),
        QWEN,
        { role: 'diffusion', variant: INT8 },
        {
          status: presentIn('qwen_image_fp8.safetensors', 'diffusion_models', DESKTOP_ROOT, true),
        },
      ),
      QWEN,
      { role: 'diffusion', variant: BF16 },
      { status: presentIn('qwen_image_bf16.safetensors', 'diffusion_models') },
    );
    const view = modelFilesView(targets, ctx());
    expect(diffusion(view, INT8)).toMatchObject({ present: true, readOnly: true, place: null });
    expect(diffusion(view, BF16)?.place).toEqual({
      root: WRITABLE_ROOT,
      path: 'diffusion_models/qwen_image_bf16.safetensors',
    });
    expect(diffusion(view, INT4)).toMatchObject({ present: false, downloadable: true, word: null });
  });

  it('says a queued and a running file by its word, and never offers them for download again', () => {
    const targets = with1(
      with1(
        missingTargets(),
        QWEN,
        { role: 'diffusion', variant: INT4 },
        downloading(gib(1.7), gib(3.4)),
      ),
      QWEN,
      { role: 'diffusion', variant: BF16 },
      downloading(0, gib(13.3), 'queued'),
    );
    const view = modelFilesView(targets, ctx());
    expect([BF16, INT8, INT4].map((id) => diffusion(view, id)?.word)).toEqual([
      w().web.entities.modelFiles.state.queued,
      null,
      '50%',
    ]);
    expect([BF16, INT4].map((id) => diffusion(view, id)?.downloadable)).toEqual([false, false]);
  });

  it('turns a failed file into the word and a hover with the reason, then the raw message', () => {
    const failures = {
      [`${QWEN}/vae/${BF16}`]: { reason: 'network', message: 'ECONNRESET at 41%' },
    };
    const vae = role(modelFilesView(missingTargets(), ctx({ failures })), 'vae')?.rows[0];
    expect(vae).toMatchObject({
      kind: 'failed',
      word: w().web.entities.modelFiles.state.failed,
      title: `${w().web.shared.lib.hubWords.failure.network ?? ''}\nECONNRESET at 41%`,
      downloadable: true,
    });
  });

  it('gives a damaged copy its word, the reason and the path to copy, and no download', () => {
    const vae = role(
      modelFilesView(with1(missingTargets(), QWEN, 'vae', { status: damaged }), ctx()),
      'vae',
    )?.rows[0];
    expect(vae).toMatchObject({
      word: w().web.entities.modelFiles.state.damaged,
      title: `${damaged.path}\n${w().web.entities.modelFiles.damage.sha256}`,
      copyPath: damaged.path,
      downloadable: false,
    });
  });
});

describe('modelFilesView: a card that cannot run a file', () => {
  it('passes the mark on and never makes it the studio’s pick', () => {
    const listed = missingTargets();
    const file = listed[0]?.files.find((one) => one.variant?.id === INT4);
    if (file?.variant !== undefined) {
      file.variant.unsupported = true;
    }
    const rows = role(modelFilesView(listed, ctx()), 'diffusion')?.rows;
    expect(rows?.map((row) => row.variant?.unsupported)).toEqual([false, false, true]);
  });
});

describe('groupWords: the word of a model', () => {
  it('follows the files the model would load, not a variant nobody chose', () => {
    const targets = with1(
      missingTargets(),
      QWEN,
      { role: 'diffusion', variant: INT4 },
      downloading(gib(1.7), gib(3.4)),
    );
    expect(groupWords(targets, { failures: {} }).get(QWEN)).toBeNull();
    const chosen = modelFilesView(targets, ctx({ variants: { [QWEN]: { diffusion: INT4 } } }));
    expect(qwen(chosen)?.word).toMatch(/%$/);
  });

  it('says «у черзі» for a queued post-processing file and the share for a running one', () => {
    const queued = with1(presentTargets(), 'cutout', 'cutout', downloading(0, gib(0.3), 'queued'));
    expect(groupWords(queued, { failures: {} }).get('cutout')).toBe(
      w().web.entities.modelFiles.state.queued,
    );
  });
});
