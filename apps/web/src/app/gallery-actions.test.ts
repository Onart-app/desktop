import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, fakeImported, makeFakeGallery } from '../testing/fake-gallery.ts';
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

import type { Frame } from '@onart/contracts';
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

const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};

describe('quick actions on a tile', () => {
  it('sends the parameters and the like of a hovered tile to their places', async () => {
    const { gallery, root, intents } = await setup(3);
    const frame = gallery.at(0);
    const tile = tileOf(root, frame);
    hover(tile);
    const label = (text: string): string => `[aria-label="${text}"]`;
    const rows = w().web.features.frameActions.rows;
    expect(tile.querySelector(label(rows.ref))).toBeNull();
    expect(tile.querySelector(label(rows.prompt))).toBeNull();
    // the corner chip opens with the pointer
    await until(() => {
      expect(tile.querySelector(label(rows.params))).not.toBeNull();
    });
    click(need(tile, label(rows.params)));
    click(need(tile, '[aria-label="Подобається"]'));

    expect(intents).toEqual([{ kind: 'params', id: frame.id }]);
    await until(() => {
      expect(gallery.calls.vote).toEqual([{ ids: [frame.id], vote: 'like' }]);
    });
  });
  it('opens the preview on a double click', async () => {
    const { gallery, root, intents } = await setup(2);
    const frame = gallery.at(1);
    tileOf(root, frame).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    // a gallery's frame opens as its card: the viewer reads the card's versions before it shows the newest
    expect(intents).toEqual([{ kind: 'open', id: frame.id, card: true }]);
  });
});

describe('keys', () => {
  it('act on the hovered tile when nothing is selected', async () => {
    const { gallery, root, intents } = await setup(3);
    const frame = gallery.at(1);
    hover(tileOf(root, frame));

    press('KeyT');
    press('KeyI');
    press('KeyR');
    press('KeyE');
    press('KeyV');
    press('KeyD');
    // D queues its own job
    expect(intents.map((intent) => intent.kind)).toEqual([
      'prompt',
      'describe',
      'ref',
      'edit',
      'variants',
    ]);
    await until(() => {
      expect(gallery.calls.submit).toMatchObject([
        { init: frame.id, profile: 'detail', mode: 'img2img', model: 'stub' },
      ]);
    });
    // Space opens the preview, which takes that key itself (its capture-phase handler runs first)

    press('Digit2');
    press('KeyB');
    await until(() => {
      expect(gallery.calls.postprocess).toEqual([
        { frameId: frame.id, kind: 'upscale-2048' },
        { frameId: frame.id, kind: 'cutout' },
      ]);
    });
    press('KeyP');
    await until(() => {
      expect(gallery.calls.vote).toEqual([{ ids: [frame.id], vote: 'like' }]);
    });
  });

  it('act on the tile under the pointer, not on the one frame that stayed selected', async () => {
    const { gallery, root, intents } = await setup(3);
    const [a, , c] = gallery.frames as [Frame, Frame, Frame];
    click(tileOf(root, a));
    hover(tileOf(root, c));

    press('KeyT');
    expect(intents).toEqual([{ kind: 'prompt', id: c.id }]);
    press('KeyP');
    await until(() => {
      expect(gallery.calls.vote).toEqual([{ ids: [c.id], vote: 'like' }]);
    });
  });

  it('act on the whole selection; Space compares two frames and a one-frame action is left alone', async () => {
    const { gallery, root, intents } = await setup(4);
    const [a, b] = gallery.frames as [Frame, Frame];
    click(tileOf(root, a));
    click(tileOf(root, b), { ctrlKey: true });

    press('KeyT');
    press('Space');
    press('KeyR');
    // «Відкрити» on two frames is the comparison, A the earlier one in the gallery's order
    const [first, second] = gallery.frames
      .map((frame) => frame.id)
      .filter((id) => [a.id, b.id].includes(id));
    expect(intents).toEqual([
      { kind: 'open', id: first, against: second },
      { kind: 'ref', ids: [a.id, b.id] },
    ]);
    press('KeyB');
    await until(() => {
      expect(gallery.calls.postprocess.map((call) => call.frameId)).toEqual([a.id, b.id]);
    });
  });

  it('do nothing with no selection and no hovered tile, and while a field has focus', async () => {
    const { gallery, root, intents } = await setup(2);
    press('KeyR');
    press('Delete');
    expect(intents).toEqual([]);
    expect(gallery.calls.trash).toEqual([]);

    const field = document.createElement('input');
    root.append(field);
    hover(tileOf(root, gallery.at(0)));
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
    expect(intents).toEqual([]);
  });

  it('move a frame to the trash with an undo in the toast', async () => {
    const { gallery, root } = await setup(3);
    const frame = gallery.at(0);
    click(tileOf(root, frame));
    press('Delete');

    await until(() => {
      expect(gallery.calls.trash).toEqual([[frame.id]]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.restore).toEqual([[frame.id]]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(3);
    });
  });

  it('a trash refused because a job reads the frame says so, and the frame stays', async () => {
    const { gallery, root } = await setup(2);
    gallery.trashRefusal = 'in-use';
    click(tileOf(root, gallery.at(0)));
    press('Delete');

    await until(() => {
      expect(document.body.querySelector('.c-toast__text')?.textContent).toBe(
        w().web.features.frameActions.holdInUse,
      );
    });
    expect(tilesOf(root)).toHaveLength(2);
  });

  it('a batch trash that fails on one frame says how many went, and the rest stays', async () => {
    const { gallery, root } = await setup(4);
    gallery.trashFailAfter = 2;
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), { ctrlKey: true });
    click(tileOf(root, gallery.at(2)), { ctrlKey: true });
    click(tileOf(root, gallery.at(3)), { ctrlKey: true });
    press('Delete');

    await until(() => {
      expect(document.body.querySelector('.c-toast__text')?.textContent).toBe(
        w().web.features.frameActions.inTrash(2, 4),
      );
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
  });

  it('download the selected frames as PNG', async () => {
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.getAttribute('href') ?? '');
    });
    const { gallery, root } = await setup(3);
    const [a, b] = gallery.frames as [Frame, Frame];
    click(tileOf(root, a));
    click(tileOf(root, b), { ctrlKey: true });
    press('KeyS', { ctrlKey: true, shiftKey: true });

    await until(() => {
      expect(downloads).toEqual([
        `/files/${a.id}?format=png&download=1`,
        `/files/${b.id}?format=png&download=1`,
      ]);
    });
  });

  it('download an own picture in the format it is stored in, not as a PNG', async () => {
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.getAttribute('href') ?? '');
    });
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const own = fakeImported({ projectId: project });
    gallery.frames = [own];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    const { root } = one;
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    click(tileOf(root, own));
    press('KeyS', { ctrlKey: true, shiftKey: true });

    await until(() => {
      expect(downloads).toEqual([`/files/${own.id}?format=jpeg&download=1`]);
    });
  });

  it('show the frame in its folder', async () => {
    const { gallery, root } = await setup(2);
    const frame = gallery.at(1);
    hover(tileOf(root, frame));
    press('KeyR', { shiftKey: true, altKey: true });

    await until(() => {
      expect(gallery.calls.reveal).toEqual([frame.id]);
    });
  });
});
describe('the right-click menu', () => {
  it('acts on the selection and hides the one-frame rows when several are selected', async () => {
    const { gallery, root, intents, frames } = await setup(4);
    const [a, b, c] = gallery.frames as [Frame, Frame, Frame];
    click(tileOf(root, a));
    click(tileOf(root, b), { ctrlKey: true });
    tileOf(root, b).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );

    await until(() => {
      expect(document.querySelector('.c-menu__item')).not.toBeNull();
    });
    const ref = [...document.querySelectorAll<HTMLElement>('.c-menu__item')].find((item) =>
      item.textContent.includes('У референси'),
    );
    click(ref ?? document.body);

    expect(intents).toEqual([{ kind: 'ref', ids: [a.id, b.id] }]);
    // a right-click on a frame outside the selection selects that frame alone
    tileOf(root, c).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(frames.selected).toEqual([c.id]);
    });
  });

  it('likes from the menu, and the same row takes the like off a liked frame', async () => {
    const { gallery, root } = await setup(2, (i) => ({ vote: i === 1 ? 'like' : undefined }));
    const [plain, liked] = gallery.frames as [Frame, Frame];
    tileOf(root, plain).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(document.querySelector('[data-menu-value="like"]')).not.toBeNull();
    });
    const row = (label: string): HTMLElement =>
      [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].find(
        (item) =>
          item.textContent.trim().startsWith(label) || item.getAttribute('aria-label') === label,
      ) ?? document.body;
    click(row('Подобається'));
    await until(() => {
      expect(gallery.calls.vote).toEqual([{ ids: [plain.id], vote: 'like' }]);
    });

    tileOf(root, liked).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(document.querySelector('[data-menu-value="like"]')).not.toBeNull();
    });
    click(row('Подобається'));
    await until(() => {
      expect(gallery.calls.vote).toEqual([
        { ids: [plain.id], vote: 'like' },
        { ids: [liked.id], vote: null },
      ]);
    });
  });
});
