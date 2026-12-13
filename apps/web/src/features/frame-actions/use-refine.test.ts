import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { fakeImported } from '../../testing/fake-import.ts';
import { refusal } from '../../testing/fake-refusal.ts';
import { modelInfoFixture } from '../../testing/fixtures.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useRefine } from './use-refine.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** `useRefine` over a fake gallery of one generated frame and one picture from outside. */
function build(
  submit?: StudioClient['generate']['submit'],
  download?: StudioClient['models']['download'],
) {
  const gallery = makeFakeGallery();
  const generated = fakeFrame({ prompt: 'the frame’s own' });
  const own = fakeImported();
  gallery.frames = [generated, own];
  const { client } = gallery.studio;
  const mounted = mountHooks(
    {
      ...client,
      generate: { ...client.generate, ...(submit === undefined ? {} : { submit }) },
      models: { ...client.models, ...(download === undefined ? {} : { download }) },
    },
    () => useRefine(),
  );
  opened.push(mounted);
  return { gallery, generated, own, refine: mounted.api };
}

describe('useRefine', () => {
  it('refines a generated frame with its own model and prompt, whatever the panel holds', async () => {
    const { gallery, generated, refine } = build();

    const outcome = await refine(generated.id, { modelId: 'other', prompt: 'the panel' });

    expect(outcome).toEqual({ kind: 'queued' });
    expect(gallery.calls.submit).toMatchObject([
      { init: generated.id, model: 'stub', prompt: 'the frame’s own', asVersion: true },
    ]);
  });

  it('refines a picture from outside with the panel’s model and prompt, as a new version of it, with no seed of its own', async () => {
    const { gallery, own, refine } = build();

    const outcome = await refine(own.id, { modelId: 'stub', prompt: 'a red door' });

    expect(outcome).toEqual({ kind: 'queued' });
    expect(gallery.calls.submit).toEqual([
      {
        projectId: own.projectId,
        threadId: own.threadId,
        model: 'stub',
        mode: 'img2img',
        prompt: 'a red door',
        profile: 'detail',
        init: own.id,
        asVersion: true,
        aspect: '16:9',
      },
    ]);
  });

  it('takes the panel’s style chip along with a picture from outside, apart from the prompt', async () => {
    const { gallery, own, refine } = build();

    await refine(own.id, { modelId: 'stub', prompt: 'a red door', style: ' neon ' });

    expect(gallery.calls.submit).toMatchObject([{ prompt: 'a red door', style: 'neon' }]);
  });

  it('tells an empty prompt field, with the key of «Промт із зображення», and sends nothing', async () => {
    const { gallery, own, refine } = build();

    for (const prompt of ['', '  \n']) {
      expect(await refine(own.id, { modelId: 'stub', prompt })).toEqual({ kind: 'failed' });
    }

    expect(gallery.calls.submit).toEqual([]);
    expect(toasts.map((toast) => toast.text)).toContain(
      w().web.features.frameActions.describeFirst(
        w().web.features.frameActions.rows.describe,
        shortcutKeys('frame.describe'),
      ),
    );
  });

  it('refuses a panel model that cannot refine, or none, and a picture asked with no panel', async () => {
    const { gallery, own, refine } = build();

    expect(await refine(own.id, { modelId: null, prompt: 'x' })).toEqual({ kind: 'failed' });
    expect(await refine(own.id, { modelId: 'nope', prompt: 'x' })).toEqual({ kind: 'failed' });
    expect(await refine(own.id)).toEqual({ kind: 'failed' });

    expect(gallery.calls.submit).toEqual([]);
  });

  it('leaves the child a procedure made alone, picture from outside or not', async () => {
    const { gallery, refine } = build();
    const cutOut = fakeImported({ mode: 'cutout', upload: undefined });
    gallery.frames.push(cutOut);

    expect(await refine(cutOut.id, { modelId: 'stub', prompt: 'x' })).toEqual({ kind: 'failed' });

    expect(gallery.calls.submit).toEqual([]);
  });

  it('names the model file a refused refine lacked, as «Згенерувати» does', async () => {
    const missing = refusal({
      code: 'CONFLICT',
      reason: 'model-files',
      details: {
        model: 'stub',
        files: [{ role: 'diffusion', variant: 'int4', name: 'stub_int4.safetensors' }],
      },
    });
    const { generated, refine } = build(() => Promise.reject(missing));

    expect(await refine(generated.id)).toEqual({ kind: 'failed' });

    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.shared.lib.engineWords.modelFilesMissingText(w().common.modelNoun),
    ]);
  });

  it('offers the download of the files a refused refine lacked, which queues the model’s files', async () => {
    const missing = refusal({
      code: 'CONFLICT',
      reason: 'model-files',
      details: {
        model: 'stub',
        files: [{ role: 'diffusion', variant: 'int4', name: 'stub_int4.safetensors' }],
      },
    });
    const asked: unknown[] = [];
    const { generated, refine } = build(
      () => Promise.reject(missing),
      (input) => {
        asked.push(input);
        return Promise.resolve({ queued: [], skipped: [] } as never);
      },
    );

    await refine(generated.id);
    const [toast] = toasts;
    expect(toast?.action?.label).toBe(w().common.download);
    toast?.action?.run();

    expect(asked).toEqual([{ targets: ['stub'] }]);
  });

  it('says plainly that a refine failed for any other reason', async () => {
    const { generated, refine } = build(() => Promise.reject(new Error('boom')));

    await refine(generated.id);

    expect(toasts.map((toast) => toast.text)).toEqual([w().web.features.frameActions.refineFailed]);
  });

  describe('a frame made with references', () => {
    const REFS = ['frm_0000000071', 'ast_0000000072'];

    /** A gallery whose model has an image-to-image mode that takes `max` references, and a frame made with `REFS` as its turn stored them. */
    function withRefs(max: number | null, trashed: string[] = [], masked = false) {
      const { gallery, generated } = build();
      const [info] = gallery.models;
      if (info === undefined) {
        throw new Error('the fake gallery has a model');
      }
      const inpaint = modelInfoFixture(undefined, true).modes.filter(
        (mode) => masked && mode.name === 'inpaint',
      );
      gallery.models = [
        {
          ...info,
          modes: [
            ...info.modes.map((mode) =>
              mode.name === 'img2img'
                ? {
                    ...mode,
                    inputs: { ...mode.inputs, refs: max === null ? null : { min: 0, max } },
                  }
                : mode,
            ),
            ...inpaint,
          ],
        },
      ];
      const made = { ...generated, refs: REFS.map(() => 'e'.repeat(64)) };
      gallery.frames = [
        made,
        ...trashed.map((id) => fakeFrame({ id, status: 'trashed' as const })),
        ...REFS.filter((id) => id.startsWith('frm') && !trashed.includes(id)).map((id) =>
          fakeFrame({ id }),
        ),
      ];
      const { client } = gallery.studio;
      const turns = [
        { id: made.turnId, kind: 'generate', request: { ...made, refs: REFS, mode: 'img2img' } },
      ];
      const uploads: { projectId: string; file: File }[] = [];
      const mounted = mountHooks(
        {
          ...client,
          threads: { get: () => Promise.resolve({ thread: { id: made.threadId }, turns }) },
          assets: {
            ...client.assets,
            upload: (input: { projectId: string; file: File }) => {
              uploads.push(input);
              return Promise.resolve({ id: 'ast_0000000099' });
            },
          },
        } as unknown as StudioClient,
        () => useRefine(),
      );
      opened.push(mounted);
      return { gallery, made, uploads, refine: mounted.api };
    }

    it('runs in the mask mode over a mask of the whole frame when the image-to-image mode takes none', async () => {
      const { gallery, made, uploads, refine } = withRefs(null, [], true);

      expect(await refine(made.id)).toEqual({ kind: 'queued' });

      expect(uploads).toHaveLength(1);
      expect(uploads[0]?.projectId).toBe(made.projectId);
      expect(gallery.calls.submit).toMatchObject([
        {
          mode: 'inpaint',
          profile: 'detail',
          init: made.id,
          mask: 'ast_0000000099',
          refs: REFS,
          detail: {},
          asVersion: true,
        },
      ]);
      expect(toasts).toEqual([]);
    });

    it('uploads no mask when the image-to-image mode takes the references', async () => {
      const { gallery, made, uploads, refine } = withRefs(3, [], true);

      await refine(made.id);

      expect(uploads).toEqual([]);
      expect(gallery.calls.submit[0]).not.toHaveProperty('mask');
    });

    it('sends both references to the detail pass', async () => {
      const { gallery, made, refine } = withRefs(3);

      expect(await refine(made.id)).toEqual({ kind: 'queued' });

      expect(gallery.calls.submit).toMatchObject([{ init: made.id, refs: REFS, asVersion: true }]);
      expect(toasts).toEqual([]);
    });

    it('says once that a mode that takes none ran without them', async () => {
      const { gallery, made, refine } = withRefs(null);

      await refine(made.id);

      expect(gallery.calls.submit[0]).not.toHaveProperty('refs');
      expect(toasts.map((toast) => toast.text)).toEqual([w().common.refsNotTaken]);
    });

    it('sends no more than the mode takes, and says so', async () => {
      const { gallery, made, refine } = withRefs(1);

      await refine(made.id);

      expect(gallery.calls.submit).toMatchObject([{ refs: [REFS[0]] }]);
      expect(toasts.map((toast) => toast.text)).toEqual([w().common.refsFewer]);
    });

    it('leaves a reference that is in the trash out and says how many', async () => {
      const { gallery, made, refine } = withRefs(3, ['frm_0000000071']);

      await refine(made.id);

      expect(gallery.calls.submit).toMatchObject([{ refs: ['ast_0000000072'] }]);
      expect(toasts.map((toast) => toast.text)).toEqual([w().common.refsGone(1)]);
    });
  });

  it('tells the user when the studio bent the request, as it does for a ratio past the model’s range (5000×100)', async () => {
    const { gallery, refine, generated } = build(() =>
      Promise.resolve({
        turnId: 'trn_0000000009',
        jobIds: ['job_0000000009'],
        cached: [],
        warnings: ['The size 5000×100 is outside the model’s tested range'],
      } as Awaited<ReturnType<StudioClient['generate']['submit']>>),
    );
    gallery.frames = [{ ...generated, width: 5000, height: 100 }];

    expect(await refine(generated.id)).toEqual({ kind: 'queued' });

    expect(toasts.map((toast) => toast.text)).toEqual([w().web.entities.frame.submit.bent]);
  });
});
