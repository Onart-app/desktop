import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { click, mountGallery, need, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import { until } from '../testing/until.ts';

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

/** A gallery of `count` frames, opened on its project, with the first two selected. */
const setup = async (count: number) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, () => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  const [a, b] = gallery.frames;
  if (a === undefined || b === undefined) {
    throw new Error('two frames');
  }
  click(tileOf(one.root, a));
  click(tileOf(one.root, b), { ctrlKey: true });
  return { gallery, a, b, ...one };
};

describe('«Вибілити фон» and «Контактний аркуш» over a selection', () => {
  it('whitens every chosen frame from the menu, one procedure each', async () => {
    const { gallery, root, a, b } = await setup(3);
    tileOf(root, b).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(document.querySelector('.c-menu__item')).not.toBeNull();
    });
    const rowOf = (words: string): HTMLElement | undefined =>
      [...document.querySelectorAll<HTMLElement>('.c-menu__item')].find((item) =>
        item.textContent.includes(words),
      );
    // the helper acts stand in the folder «Обробити»
    const rows = w().web.features.frameActions.rows;
    click(rowOf(rows.process) ?? document.body);
    await until(() => {
      expect(rowOf(rows.whiten)?.textContent).toContain(rows.whiten);
    });
    click(rowOf(rows.whiten) ?? document.body);
    await until(() => {
      expect(gallery.calls.postprocess).toEqual([
        { frameId: a.id, kind: 'whiten' },
        { frameId: b.id, kind: 'whiten' },
      ]);
    });
  });

  it('makes the sheet from the selection bar and shows it in the viewer from the bytes of the answer', async () => {
    const made = vi.spyOn(URL, 'createObjectURL');
    const { gallery, root, a, b } = await setup(3);
    await until(() => {
      expect(root.querySelector('.c-gallery-selection-bar')).not.toBeNull();
    });
    click(need(root, '.c-gallery-selection-bar [aria-label="Контактний аркуш"]'));
    await until(() => {
      expect(gallery.calls.sheet).toEqual([[a.id, b.id]]);
    });
    await until(() => {
      expect(made).toHaveBeenCalledTimes(1);
    });
    const sheet = made.mock.calls[0]?.[0] as Blob;
    expect(sheet.type).toBe('image/png');
    expect(await sheet.text()).toBe('PNG-bytes');
  });
});
