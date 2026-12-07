import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { setHost } from '../testing/host.ts';
import { until } from '../testing/until.ts';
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

/**
 * Shift deletes for good from the gallery's doors: the tile's and the selection's menu, the selection bar and the keys
 * each trash with no Shift and, with Shift, ask once and then delete for good in one call (`frames.purge { active }`), after which
 * the frames are gone and nothing sits in the trash. Off the PC, Shift changes nothing.
 */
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
  for (const leftover of document.body.querySelectorAll('[role="alertdialog"]')) {
    leftover.remove();
  }
  setHost('localhost');
});

async function open() {
  const gallery = makeFakeGallery();
  const home = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = [
    fakeFrame({ projectId: home, prompt: 'one' }),
    fakeFrame({ projectId: home, prompt: 'two' }),
    fakeFrame({ projectId: home, prompt: 'three' }),
  ];
  const one = await mountGallery(gallery.studio, `/p/${home}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(3);
  });
  return { gallery, ...one };
}

const dialog = (): HTMLElement | null => document.body.querySelector('[role="alertdialog"]');
const confirm = (): void => {
  click(need(document.body, '[data-testid="confirm-action"]'));
};
const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};
const contextMenu = (tile: Element, shiftKey = false): void => {
  tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, shiftKey }));
};
/** The red last row of the open menu. */
/** The strip's trash button: red, and it reads «Видалити назавжди» while Shift is held. */
const dangerRow = (): HTMLElement =>
  need(document.body, '.c-menu__strip [data-menu-value="trash"]');
const shift = (type: 'keydown' | 'keyup', held: boolean): void => {
  window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', shiftKey: held, bubbles: true }));
};

describe('the menu of a tile and of a selection', () => {
  it('trashes with no Shift, with no question', async () => {
    const { gallery, root } = await open();
    contextMenu(tileOf(root, gallery.at(0)));
    await until(() => {
      expect(dangerRow().getAttribute('aria-label')).toContain(
        w().web.features.frameActions.rows.trash,
      );
    });

    click(dangerRow());

    await until(() => {
      expect(gallery.calls.trash).toEqual([[gallery.at(0).id]]);
    });
    expect(dialog()).toBeNull();
    expect(gallery.calls.purge).toEqual([]);
  });

  it('reads «Видалити назавжди» when the right click is made with Shift down, and asks before it deletes for good', async () => {
    const { gallery, root } = await open();
    const frame = gallery.at(1);
    contextMenu(tileOf(root, frame), true);
    await until(() => {
      expect(dangerRow().getAttribute('aria-label')).toContain(
        w().web.features.frameActions.rows.purge,
      );
    });

    click(dangerRow(), { shiftKey: true });

    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    // nothing has moved before the answer
    expect(gallery.calls.trash).toEqual([]);
    expect(gallery.calls.purge).toEqual([]);
    confirm();
    await until(() => {
      expect(gallery.calls.purge).toEqual([{ ids: [frame.id], active: true }]);
    });
    // one call, no trash step of the SPA's
    expect(gallery.calls.trash).toEqual([]);
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    shift('keyup', false);
  });

  it('asks once for a whole selection, and Esc leaves everything where it was', async () => {
    const { gallery, root } = await open();
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), { ctrlKey: true });
    contextMenu(tileOf(root, gallery.at(1)));
    await until(() => {
      expect(dangerRow()).not.toBeNull();
    });
    shift('keydown', true);
    click(dangerRow(), { shiftKey: true });
    await until(() => {
      expect(dialog()?.textContent).toContain(
        w().web.features.frameActions.purgeQuestion(
          w().web.features.frameActions.rows.purge,
          2,
          false,
          0,
        ),
      );
    });

    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );

    await until(() => {
      expect(dialog()).toBeNull();
    });
    expect(gallery.calls.purge).toEqual([]);
    expect(gallery.calls.trash).toEqual([]);
    expect(tilesOf(root)).toHaveLength(3);
    shift('keyup', false);
  });
});

describe('the selection bar', () => {
  it('trashes on a click, and with Shift reads «Видалити назавжди» and asks', async () => {
    const { gallery, root } = await open();
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), { ctrlKey: true });
    const bar = await until(() => need(root, '.c-gallery-selection-bar'));

    shift('keydown', true);
    await until(() => {
      expect(
        bar.querySelector(`[aria-label="${w().web.features.frameActions.rows.purge}"]`),
      ).not.toBeNull();
    });
    expect(
      bar.querySelector(`[aria-label="${w().web.features.frameActions.rows.trash}"]`),
    ).toBeNull();
    click(need(bar, '[aria-label="Видалити назавжди"]'), { shiftKey: true });
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    confirm();

    await until(() => {
      expect(gallery.calls.purge).toEqual([
        { ids: [gallery.at(0).id, gallery.at(1).id], active: true },
      ]);
    });
    expect(gallery.calls.trash).toEqual([]);
    shift('keyup', false);
  });
});

describe('the keys', () => {
  it('Del trashes the hovered tile with no question', async () => {
    const { gallery, root } = await open();
    hover(tileOf(root, gallery.at(2)));

    press('Delete');

    await until(() => {
      expect(gallery.calls.trash).toEqual([[gallery.at(2).id]]);
    });
    expect(dialog()).toBeNull();
    expect(gallery.calls.purge).toEqual([]);
  });

  it('Shift+Del asks, and the answer deletes the hovered tile for good', async () => {
    const { gallery, root } = await open();
    const frame = gallery.at(2);
    hover(tileOf(root, frame));

    press('Delete', { shiftKey: true });

    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(gallery.calls.trash).toEqual([]);
    confirm();
    await until(() => {
      expect(gallery.calls.purge).toEqual([{ ids: [frame.id], active: true }]);
    });
    expect(gallery.calls.trash).toEqual([]);
  });

  it('off the PC Shift changes nothing: Shift+Del trashes like Del, and the menu row stays «У кошик»', async () => {
    setHost('192.168.1.20');
    const { gallery, root } = await open();
    hover(tileOf(root, gallery.at(0)));

    press('Delete', { shiftKey: true });

    await until(() => {
      expect(gallery.calls.trash).toEqual([[gallery.at(0).id]]);
    });
    expect(dialog()).toBeNull();
    expect(gallery.calls.purge).toEqual([]);
    contextMenu(tileOf(root, gallery.at(1)), true);
    await until(() => {
      expect(dangerRow().getAttribute('aria-label')).toContain(
        w().web.features.frameActions.rows.trash,
      );
    });
  });
});
