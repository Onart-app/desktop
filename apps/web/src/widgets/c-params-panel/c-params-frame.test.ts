import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { studioWithFrames } from '../../testing/frames-studio.ts';
import { until } from '../../testing/until.ts';
import {
  A,
  B,
  C,
  D,
  cleanUp,
  mountReady,
  pressGenerate,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

afterEach(cleanUp);

describe('«Застосувати параметри»', () => {
  it('puts the frame’s parameters into the draft and starts nothing', async () => {
    const studio = studioWithFrames();
    const { store } = await mountReady(studio);
    const draft = useDraftStore();

    store.emit({ kind: 'params', id: A });
    await until(() => {
      expect(draft.modelId).toBe('stub');
    });
    expect(draft).toMatchObject({
      profileKey: 'detail',
      prompt: 'a fox',
      aspect: '4:3',
      seed: '99',
      seedFixed: false,
    });
    expect(studio.submitted).toEqual([]);
  });

  it('«Той самий кадр на іншій моделі» sends the frame’s request on the picked model with its seed, project and thread, and the draft stays as it was', async () => {
    const studio = studioWithFrames();
    const { store } = await mountReady(studio);
    const draft = useDraftStore();
    const before = { ...draft.$state };

    store.emit({ kind: 'on-model', id: A, model: 'qwen-image-2.1' });
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });

    expect(studio.submitted[0]).toMatchObject({
      model: 'qwen-image-2.1',
      mode: 't2i',
      prompt: 'a fox',
      projectId: 'prj_0000000001',
      threadId: 'thr_0000000001',
      seeds: [99],
      of: A,
    });
    expect(draft.$state).toEqual(before);
    expect(toastTexts()).toEqual([]);
  });

  it('says what the other model did not take, once, after the ask went', async () => {
    const studio = studioWithFrames();
    const [turn] = studio.turns;
    if (turn?.kind === 'generate') {
      turn.request.advanced = { steps: 99 };
    }
    const { store } = await mountReady(studio);

    store.emit({ kind: 'on-model', id: A, model: 'qwen-image-2.1' });
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });

    expect(studio.submitted[0]).not.toHaveProperty('advanced.steps');
    await until(() => {
      const words = w().web.features.compose.otherModel;
      expect(toastTexts()).toEqual([words.notCarried(words.dropped.steps)]);
    });
  });

  it('sends nothing to a model that cannot take the frame’s pictures', async () => {
    const studio = studioWithFrames();
    const [turn] = studio.turns;
    if (turn?.kind === 'generate') {
      turn.request.mode = 'tint';
      turn.request.mask = 'frm_000000000c';
      turn.request.init = 'frm_000000000b';
    }
    const { store } = await mountReady(studio);

    store.emit({ kind: 'on-model', id: A, model: 'qwen-image-2.1' });
    await until(() => {
      expect(toastTexts()).toEqual([w().web.features.compose.otherModel.cannot.mask.line]);
    });
    expect(studio.submitted).toEqual([]);
  });

  it('keeps `of` when a frame that repeats another is asked again on its own model', async () => {
    const studio = studioWithFrames();
    const [turn] = studio.turns;
    if (turn?.kind === 'generate') {
      turn.request.of = B;
    }
    const { store } = await mountReady(studio);

    store.emit({ kind: 'variants', ids: [A] });
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ model: 'stub', of: B });
  });

  it('shows the seed without fixing it: a generation draws a new one, fixing by hand sends the shown one', async () => {
    const studio = studioWithFrames();
    const { wrapper, store } = await mountReady(studio);
    const draft = useDraftStore();

    store.emit({ kind: 'params', id: A });
    await until(() => {
      expect(draft.seed).toBe('99');
    });
    const lock = wrapper.get<HTMLElement>('[aria-label="Зафіксувати сид"]');
    expect(lock.element.getAttribute('aria-pressed')).toBe('false');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.seeds).toEqual({ count: draft.count });

    draft.seed = '99';
    lock.element.click();
    await until(() => {
      expect(draft.seedFixed).toBe(true);
    });
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]?.seeds).toEqual({ from: 99, to: 98 + draft.count });
  });

  it('on a cut-out takes the parameters of the frame it was cut from', async () => {
    const studio = studioWithFrames();
    studio.frames.set(C, frameFixture(C, { mode: 'cutout', parentId: A, prompt: '' }));
    const { store } = await mountReady(studio);
    const draft = useDraftStore();

    store.emit({ kind: 'params', id: C });
    await until(() => {
      expect(draft.modelId).toBe('stub');
    });
    expect(draft).toMatchObject({ prompt: 'a fox', seed: '99', seedFixed: false });
    expect(studio.submitted).toEqual([]);
  });

  it('on a cut-out whose original is gone takes the cut-out’s own copied fields, never locked', async () => {
    const studio = studioWithFrames();
    studio.frames.set(
      D,
      frameFixture(D, {
        mode: 'cutout',
        parentId: 'frm_00000000ff',
        model: 'stub',
        prompt: 'a copied fox',
        seed: 302,
      }),
    );
    const { store } = await mountReady(studio);
    const draft = useDraftStore();

    store.emit({ kind: 'params', id: D });
    await until(() => {
      expect(draft.modelId).toBe('stub');
    });
    expect(draft).toMatchObject({
      prompt: 'a copied fox',
      seed: '302',
      seedFixed: false,
    });
    expect(toastTexts()).not.toContain(w().web.features.compose.noParams);
    expect(studio.submitted).toEqual([]);
  });

  it('is undone by «Скасувати», which puts the draft back exactly as it was', async () => {
    const studio = studioWithFrames();
    const { wrapper, store } = await mountReady(studio);
    const draft = useDraftStore();
    await typePrompt(wrapper, 'old prompt');
    const before = {
      modelId: draft.modelId,
      profileKey: draft.profileKey,
      aspect: draft.aspect,
      steps: draft.steps,
      cfg: draft.cfg,
      seed: draft.seed,
      seedFixed: draft.seedFixed,
    };

    store.emit({ kind: 'params', id: A });
    await until(() => {
      expect(toastTexts()).toHaveLength(1);
    });
    expect(draft.prompt).toBe('a fox');

    undoLastToast();
    await flushPromises();
    expect(draft.prompt).toBe('old prompt');
    expect(draft).toMatchObject(before);
  });
});
