import { afterEach, describe, expect, it } from 'vitest';

import { framesWord } from '../../shared/lib/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { helperRow } from '../../testing/helper-row.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { flatMenu } from '../../testing/menu-flat.ts';
import { qwenInfo, stubInfo } from '../../testing/fake-models.ts';
import { fakeSettings } from '../../testing/settings-studio.ts';
import { w } from '../../shared/i18n/index.ts';
import { until } from '../../testing/until.ts';
import { actRefusals, catalogKindOf, splitWhitenable } from './act-refusal.ts';
import { frameMenuEntries } from './frame-menu.ts';
import { useSelectionActions } from './use-selection-actions.ts';

import type { FrameId, HelperRow, ModelInfo, ProjectId } from '@onart/contracts';
import type { MenuItem } from '../../shared/ui/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** The row of `value` in a menu. */
const rowOf = (entries: ReturnType<typeof frameMenuEntries>, value: string): MenuItem | undefined =>
  flatMenu(entries).find(
    (entry): entry is MenuItem =>
      typeof entry !== 'string' && 'value' in entry && entry.value === value,
  );

describe('the acts that apply but cannot act now', () => {
  it('stands the helper acts disabled with their reason and the way to the catalog when no model of the kind is installed', () => {
    const refused = actRefusals({ upscaler: false, cutout: true, restorer: false }, []);
    expect(Object.keys(refused).toSorted()).toEqual(['clean', 'upscale', 'upscale-to']);

    const entries = frameMenuEntries(1, { allLiked: false, allDisliked: false, refused });
    const row = rowOf(entries, 'upscale-to');
    expect(row).toMatchObject({ disabled: true, meta: w().web.entities.helpers.noModel });
    // the way out is the row's trailing button, which reports the kind its catalog opens at
    expect(catalogKindOf(row?.trail?.value ?? '')).toBe('upscaler');
    expect(rowOf(entries, 'cutout')?.disabled).toBeUndefined();
    // «Очистити кадр» with no restorer installed: disabled, and its way out leads to the restorers' catalog
    expect(rowOf(entries, 'clean')).toMatchObject({
      disabled: true,
      meta: w().web.entities.helpers.noModel,
    });
    expect(catalogKindOf(rowOf(entries, 'clean')?.trail?.value ?? '')).toBe('restorer');
  });

  it("stands «Ділянки…» of «Деталізувати» disabled with its reason where the frame's model takes no start image, and on while that is not known", () => {
    const plain = { allLiked: false, allDisliked: false };
    const refused = frameMenuEntries(1, {
      ...plain,
      refused: actRefusals({}, [], undefined, false),
    });
    expect(rowOf(refused, 'detail-areas')).toMatchObject({
      disabled: true,
      meta: w().common.noDetailMode,
    });
    // the whole-frame act is the other row of the same folder, untouched
    expect(rowOf(refused, 'detail')?.disabled).toBeUndefined();
    const unknown = frameMenuEntries(1, { ...plain, refused: actRefusals({}, []) });
    expect(rowOf(unknown, 'detail-areas')?.disabled).toBeUndefined();
  });

  it('leaves a helper act on while the models are not known yet', () => {
    expect(actRefusals({}, [])).toEqual({});
  });

  it('whiten stands disabled with its reason only when no frame can be whitened: the child of a whiten, or a ground that is not white', () => {
    const whitened = frameMenuEntries(1, {
      allLiked: false,
      allDisliked: false,
      refused: actRefusals({}, ['whitened']),
    });
    const words = w().web.features.frameActions;
    expect(rowOf(whitened, 'whiten')).toMatchObject({
      disabled: true,
      meta: words.whiteAlreadyMeta,
    });
    expect(actRefusals({}, ['other', 'whitened']).whiten?.meta).toBe(words.notWhiteMeta);
    expect(actRefusals({}, ['other', 'white']).whiten).toBeUndefined();
    // a frame with no fact stays on: the studio reads it on the first press
    expect(actRefusals({}, ['other', undefined]).whiten).toBeUndefined();
  });

  it('splits a selection for whiten into the frames it can work on and how many it leaves out', () => {
    const facts = { a: 'white', b: 'other', c: 'whitened', d: undefined } as const;
    expect(splitWhitenable(['a', 'b', 'c', 'd'] as const, (id) => facts[id])).toEqual({
      fit: ['a', 'd'],
      skipped: 2,
    });
  });
});

/** Three frames, and `useSelectionActions` over a studio whose installed helper models are `installed`. */
function build(
  installed: HelperRow[],
  whites: Partial<Record<number, 'white' | 'other' | 'whitened'>>,
  models: ModelInfo[] = [qwenInfo(), stubInfo()],
) {
  const gallery = makeFakeGallery();
  const home = (gallery.studio.projects[0]?.id ?? '') as ProjectId;
  gallery.frames = [0, 1, 2].map(() => fakeFrame({ projectId: home }));
  const base = gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  const client = {
    ...base,
    settings: { ...base.settings, get: () => Promise.resolve(fakeSettings()) },
    models: { ...base.models, list: () => Promise.resolve(models) },
    helpers: {
      ...base.helpers,
      list: () =>
        Promise.resolve({ items: installed, total: installed.length, next: null, hidden: 0 }),
    },
  } as unknown as typeof gallery.studio.client;
  const ids = gallery.frames.map((frame) => frame.id);
  const mounted = mountHooks(client, () =>
    useSelectionActions({
      voteOf: () => undefined,
      favoriteOf: () => false,
      whiteOf: (id: FrameId) => whites[ids.indexOf(id)],
      modelOf: () => stubInfo().id,
    }),
  );
  opened.push(mounted);
  return { gallery, ids, acts: mounted.api, queryClient: mounted.queryClient };
}

describe('a press on an act that cannot act now', () => {
  it('sends only the frames whiten can work on over a selection, and says how many it left out', async () => {
    const { gallery, ids, acts } = build([], { 0: 'white', 1: 'other', 2: 'whitened' });

    expect(acts.run('whiten', ids)).toBe(true);

    await until(() => {
      expect(gallery.calls.postprocess.map((call) => call.frameId)).toEqual([ids[0]]);
    });
    expect(toasts.map((toast) => toast.text)).toContain(
      w().web.features.frameActions.skippedFrames(
        framesWord(2).toLowerCase(),
        w().web.features.frameActions.notWhiteMeta.toLowerCase(),
      ),
    );
  });

  it('is a dead key when no model of the kind is installed: nothing is sent and nothing is said', async () => {
    const { gallery, ids, acts, queryClient } = build([], {});
    await until(() => {
      expect(queryClient.isFetching()).toBe(0);
    });

    expect(acts.run('cutout', ids)).toBe(true);
    expect(acts.run('upscale', ids)).toBe(true);

    expect(gallery.calls.postprocess).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it('runs the act once a model of its kind is installed', async () => {
    const present = helperRow({
      id: 'cutout:ckpt_base.pth',
      kind: 'cutout',
      file: 'ckpt_base.pth',
      state: { state: 'present', name: 'x' },
    });
    const { gallery, ids, acts, queryClient } = build([present], {});
    await until(() => {
      expect(queryClient.isFetching()).toBe(0);
    });

    acts.run('cutout', ids);

    await until(() => {
      expect(gallery.calls.postprocess).toHaveLength(ids.length);
    });
  });
});

describe('«Той самий кадр на іншій моделі» with no other model to ask', () => {
  it('stands disabled with its reason while the frame’s own is the only installed model, and its key does nothing', async () => {
    const { ids, acts, queryClient } = build([], {}, [stubInfo()]);
    await until(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    const [only] = ids;
    const reason = w().web.features.frameActions.noOtherModelLine;

    expect(acts.refusalOf('other-model', only === undefined ? [] : [only])?.line).toBe(reason);
    const entries = frameMenuEntries(1, {
      allLiked: false,
      allDisliked: false,
      refused: acts.refusalsOf(only === undefined ? [] : [only]),
    });
    expect(rowOf(entries, 'other-model')).toMatchObject({ disabled: true, hint: reason });
  });

  it('is left on while another model is installed or the list is not read', async () => {
    const { ids, acts, queryClient } = build([], {});
    const [only] = ids;
    expect(actRefusals({}, [], undefined)).toEqual({});
    await until(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(acts.refusalOf('other-model', only === undefined ? [] : [only])).toBeUndefined();
  });
});
