import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import type { Frame } from '@onart/contracts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** A gallery of `count` frames, opened on its project; resolves once every tile is drawn. */
const setup = async (count: number) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, () => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, ...one };
};

describe('«Дублювати»', () => {
  /** Ctrl+D as a browser sends it: cancelable, so a test sees whether the studio took it. */
  const ctrlD = (target: EventTarget = window): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      code: 'KeyD',
      key: 'd',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
  };

  it('copies the chosen frames on Ctrl+D, the copies stand beside them, and «Скасувати» trashes the copies', async () => {
    const { gallery, root } = await setup(3);
    const [a, b, c] = gallery.frames as [Frame, Frame, Frame];
    click(tileOf(root, a));
    click(tileOf(root, b), { ctrlKey: true });

    expect(ctrlD().defaultPrevented).toBe(true);
    await until(() => {
      expect(gallery.calls.duplicate).toEqual([[a.id, b.id]]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(5);
    });
    const originals = [a.id, b.id, c.id];
    const copies = gallery.frames.map((frame) => frame.id).filter((id) => !originals.includes(id));
    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.trash).toEqual([copies]);
    });
  });

  it('takes the key with nothing chosen (no bookmark dialog) and leaves it to a text field', async () => {
    const { gallery, root } = await setup(2);
    expect(ctrlD().defaultPrevented).toBe(true);
    expect(gallery.calls.duplicate).toEqual([]);

    const field = document.createElement('input');
    root.append(field);
    field.focus();
    expect(ctrlD(field).defaultPrevented).toBe(false);
  });
});
