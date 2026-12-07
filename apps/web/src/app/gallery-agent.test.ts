import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import {
  click,
  mountGallery,
  need,
  press,
  stubScrollArea,
  tileOf,
  tilesOf,
} from './gallery-harness.ts';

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

/** A gallery of `count` frames, opened on its project; resolves once every tile is drawn. */
const setup = async (count: number, make: (i: number) => Record<string, unknown> = () => ({})) => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, (_, i) =>
    fakeFrame({ projectId: project, ...make(i) }),
  );
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, project, ...one };
};

describe('the «Коментар…» row and the C key', () => {
  const commentRow = (): HTMLElement => {
    const row = [...document.querySelectorAll<HTMLElement>('.c-menu__item')].find((item) =>
      item.textContent.includes('Коментар…'),
    );
    if (row === undefined) {
      throw new Error('no comment row');
    }
    return row;
  };
  const openMenu = (tile: Element): void => {
    tile.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }),
    );
  };

  it('the row sends the comment intent for the one frame', async () => {
    const { gallery, root, intents } = await setup(3);
    const frame = gallery.at(1);
    openMenu(tileOf(root, frame));
    await until(() => {
      expect(commentRow()).toBeDefined();
    });
    commentRow().click();
    expect(intents).toContainEqual({ kind: 'comment', id: frame.id });
  });
  it('is not in the menu of several frames, and its key does nothing', async () => {
    const { gallery, root, frames, intents } = await setup(3);
    frames.select([gallery.at(0).id, gallery.at(1).id]);
    openMenu(tileOf(root, gallery.at(0)));
    await until(() => {
      expect(document.querySelector('.c-menu__item')).not.toBeNull();
    });
    document
      .querySelector('.c-menu')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
      );
    press('KeyC');
    expect(intents).toEqual([]);
  });
});

describe('the comment from the gallery to the preview and back', () => {
  const field = (): HTMLTextAreaElement | null =>
    document.body.querySelector<HTMLTextAreaElement>('[data-testid="preview-comment"] textarea');

  it('the preview opens on «Коментар…» with the field focused, and its text is sent for the frame', async () => {
    const { gallery, root, router } = await setup(3);
    const frame = gallery.at(1);
    tileOf(root, frame).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }),
    );
    await until(() => {
      expect(document.querySelectorAll('.c-menu__item').length).toBeGreaterThan(5);
    });
    [...document.querySelectorAll<HTMLElement>('.c-menu__item')]
      .find((item) => item.textContent.includes('Коментар…'))
      ?.click();
    await until(() => {
      expect(router.currentRoute.value.query.frame).toBe(frame.id);
    });
    await until(() => {
      expect(document.activeElement).toBe(field());
    });
    const textarea = field();
    if (textarea === null) {
      throw new Error('no field');
    }
    textarea.value = 'make it warmer';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.blur();
    await until(() => {
      expect(gallery.calls.comment).toEqual([{ id: frame.id, comment: 'make it warmer' }]);
    });
  });

  it('deletes from the preview, and «Скасувати» sends the old text back', async () => {
    const { gallery, root } = await setup(2, (i) => (i === 0 ? { comment: 'old note' } : {}));
    const frame = gallery.at(0);
    tileOf(root, frame).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await until(() => {
      expect(field()?.value).toBe('old note');
    });
    document.body.querySelector<HTMLElement>('[aria-label="Видалити коментар"]')?.click();
    await until(() => {
      expect(gallery.calls.comment).toEqual([{ id: frame.id, comment: null }]);
    });
    await until(() => {
      need(document.body, '.c-toast__undo');
    });
    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.comment).toEqual([
        { id: frame.id, comment: null },
        { id: frame.id, comment: 'old note' },
      ]);
    });
  });
});
