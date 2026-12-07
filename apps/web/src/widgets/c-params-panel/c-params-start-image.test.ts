import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { useWindowDoor } from '../../features/window-door/index.ts';
import { builtEntryInfo } from '../../testing/fake-models.ts';
import { fakeParamsStudio, holdFrames } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import {
  A,
  B,
  cleanUp,
  menuRows,
  mountReady,
  pickRow,
  pressGenerate,
  undoLastToast,
  typePrompt,
} from './test-harness.ts';

afterEach(cleanUp);

describe('a start image in the panel', () => {
  it('takes a picture on a built entry as the start image, and sends it as init with «Сила зміни» only where it departs', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A]);
    studio.models[0] = { ...builtEntryInfo(), default: true };
    const { wrapper, store } = await mountReady(studio);
    store.emit({ kind: 'ref', ids: [A] });
    await until(() => {
      expect(useDraftStore().refs).toHaveLength(1);
    });
    await typePrompt(wrapper, 'акварель');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ mode: 'img2img', init: A });
    expect(studio.submitted[0]).not.toHaveProperty('refs');
    expect(studio.submitted[0]).not.toHaveProperty('strength');

    useDraftStore().strength = 0.3;
    await flushPromises();
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]).toMatchObject({ mode: 'img2img', init: A, strength: 0.3 });
  });

  it('makes Qwen’s base the start image from the base circle’s menu, and back', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A]);
    const { wrapper, store } = await mountReady(studio);
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(useDraftStore().base).toBe(true);
    });
    const circle = () => wrapper.findAll('.c-refs-zone [data-testid="ref-circle"]')[0];
    await circle()?.trigger('contextmenu', { clientX: 10, clientY: 10 });
    await until(() => {
      expect(menuRows().length).toBeGreaterThan(1);
    });
    await pickRow('Стартове зображення');
    await until(() => {
      expect(useDraftStore().startImage).toBe(true);
    });
    await typePrompt(wrapper, 'акварель');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ mode: 'img2img', init: A });
    expect(studio.submitted[0]).not.toHaveProperty('refs');

    await circle()?.trigger('contextmenu', { clientX: 10, clientY: 10 });
    await until(() => {
      expect(menuRows().length).toBeGreaterThan(1);
    });
    await pickRow('Редагувати базу');
    expect(useDraftStore().startImage).toBe(false);
  });

  it('replaces the start image of a built entry with a picture added to its full zone, and undoes it', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A, B]);
    studio.models[0] = { ...builtEntryInfo(), default: true };
    const { store } = await mountReady(studio);
    store.emit({ kind: 'ref', ids: [A] });
    await until(() => {
      expect(useDraftStore().refs.map((ref) => ref.id)).toEqual([A]);
    });
    store.emit({ kind: 'ref', ids: [B] });
    await until(() => {
      expect(useDraftStore().refs.map((ref) => ref.id)).toEqual([B]);
    });
    undoLastToast();
    await until(() => {
      expect(useDraftStore().refs.map((ref) => ref.id)).toEqual([A]);
    });
  });

  it('starts a frame from the picture of an agent’s `window fill --init`, as the panel’s row does', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A]);
    const { wrapper } = await mountReady(studio);
    const result = await useWindowDoor().panel?.fill({ init: A });
    expect(result?.done).toBe(true);
    expect(useDraftStore().startImage).toBe(true);
    await typePrompt(wrapper, 'акварель');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ mode: 'img2img', init: A });
  });
});
