import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { recordAct, useActStore } from '../shared/lib/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, press, stubScrollArea } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  localStorage.clear();
});

/** The queue scene mounted on its open project, the history icon drawn. */
async function open() {
  const scene = makeQueueScene();
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="history-trigger"]')).not.toBeNull();
  });
  return one;
}

const rows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-history-row]'),
];
const rowAt = (index: number): HTMLElement => {
  const found = rows()[index];
  if (found === undefined) {
    throw new Error(`no history row ${String(index)}`);
  }
  return found;
};
const states = (): string[] =>
  rows().map((row) => `${row.dataset.key ?? ''}:${row.dataset.state ?? ''}`);

describe('the history icon and its list', () => {
  it('closes on its own key from an empty list, where no row has the focus, and gives the focus back to where it was', async () => {
    const one = await open();
    const tile = document.createElement('div');
    tile.setAttribute('data-tile-key', 'x');
    tile.tabIndex = 0;
    one.root.append(tile);
    tile.focus();
    press('KeyH');
    await until(() => {
      expect(document.body.querySelector('[data-testid="history-empty"]')).not.toBeNull();
    });
    await until(() => {
      expect(document.activeElement).toBe(need(document.body, '[data-testid="history-popover"]'));
    });
    press('KeyH', {}, need(document.body, '[data-testid="history-popover"]'));
    await until(() => {
      expect(document.body.querySelector('[data-testid="history-popover"]')).toBeNull();
    });
    expect(document.activeElement).toBe(tile);
  });

  it('lists the journal newest first, and a row’s ↶ rolls back to and including that row', async () => {
    const one = await open();
    const undoOld = vi.fn();
    const undoFresh = vi.fn();
    const redoFresh = vi.fn();
    const old = recordAct({ mark: 'setting', label: 'Older', undo: undoOld, redo: vi.fn() });
    const fresh = recordAct({ mark: 'setting', label: 'Newer', undo: undoFresh, redo: redoFresh });
    click(need(one.root, '[data-testid="history-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(2);
    });
    expect(rows().map((row) => row.textContent)).toEqual([
      expect.stringContaining('Newer'),
      expect.stringContaining('Older'),
    ]);
    // the newest row's ↶ takes back its own act only
    click(need(rowAt(0), '.c-history-row__flip'));
    await until(() => {
      expect(undoFresh).toHaveBeenCalledTimes(1);
      expect(states()).toEqual([`${fresh}:undone`, `${old}:done`]);
    });
    expect(undoOld).not.toHaveBeenCalled();
    // the grey row's ↷ brings it back
    click(need(rowAt(0), '.c-history-row__flip'));
    await until(() => {
      expect(redoFresh).toHaveBeenCalledTimes(1);
      expect(states()).toEqual([`${fresh}:done`, `${old}:done`]);
    });
    // the oldest row's ↶ takes back every act, itself included
    click(need(rowAt(1), '.c-history-row__flip'));
    await until(() => {
      expect(undoOld).toHaveBeenCalledTimes(1);
      expect(states()).toEqual([`${fresh}:undone`, `${old}:undone`]);
    });
  });

  it('presses the right box of the focused row on Enter, and Ctrl+Z in the open list moves the boundary one row', async () => {
    const one = await open();
    const undo = vi.fn();
    recordAct({ mark: 'setting', label: 'Newer', undo, redo: vi.fn() });
    click(need(one.root, '[data-testid="history-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(1);
    });
    // Enter on the only row presses its ↶: the journal goes back to before every act
    const only = rowAt(0);
    only.focus();
    press('Enter', {}, only);
    await until(() => {
      expect(undo).toHaveBeenCalledTimes(1);
    });
    press('KeyZ', { ctrlKey: true }, only);
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toContain(w().web.shared.ui.toast.nothingToUndo);
    });
  });
});

describe('«Застосувати» in the list’s head', () => {
  const apply = (): HTMLElement | null =>
    document.body.querySelector<HTMLElement>('[data-testid="history-apply"]');

  it('shows only while a row is rolled back, drops the grey rows at once and keeps the boundary', async () => {
    const one = await open();
    const redo = vi.fn();
    const old = recordAct({ mark: 'setting', label: 'Older', undo: vi.fn(), redo: vi.fn() });
    const fresh = recordAct({ mark: 'setting', label: 'Newer', undo: vi.fn(), redo });
    click(need(one.root, '[data-testid="history-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(2);
    });
    expect(apply()).toBeNull();

    click(need(rowAt(0), '.c-history-row__flip'));
    await until(() => {
      expect(states()).toEqual([`${fresh}:undone`, `${old}:done`]);
      expect(apply()).not.toBeNull();
    });
    expect(need(document.body, '[data-testid="history-apply"]').textContent).toContain(
      w().common.apply,
    );

    click(need(document.body, '[data-testid="history-apply"]'));
    await until(() => {
      expect(states()).toEqual([`${old}:done`]);
      expect(apply()).toBeNull();
    });
    expect(redo).not.toHaveBeenCalled();
    // nothing is left to bring back: the boundary is where it was
    press('KeyZ', { ctrlKey: true, shiftKey: true }, need(document.body, '[data-history-row]'));
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toContain(w().web.shared.ui.toast.nothingToRedo);
    });
  });
});

describe('«Очистити» in the list’s head', () => {
  const clear = (): HTMLElement | null =>
    document.body.querySelector<HTMLElement>('[data-testid="history-clear"]');

  it('stands instead of «Застосувати», survives a double click on it, and empties the list', async () => {
    const one = await open();
    const old = recordAct({ mark: 'setting', label: 'Older', undo: vi.fn(), redo: vi.fn() });
    recordAct({ mark: 'setting', label: 'Newer', undo: vi.fn(), redo: vi.fn() });
    click(need(one.root, '[data-testid="history-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(2);
    });
    expect(clear()).not.toBeNull();

    click(need(rowAt(0), '.c-history-row__flip'));
    await until(() => {
      expect(document.body.querySelector('[data-testid="history-apply"]')).not.toBeNull();
      expect(clear()).toBeNull();
    });
    const button = need(document.body, '[data-testid="history-apply"]');
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await until(() => {
      expect(clear()).not.toBeNull();
    });
    // the second click of that double click lands on the button in the same place
    need(document.body, '[data-testid="history-clear"]').dispatchEvent(
      new MouseEvent('click', { bubbles: true, detail: 2 }),
    );
    await until(() => {
      expect(states()).toEqual([`${old}:done`]);
    });

    click(need(document.body, '[data-testid="history-clear"]'));
    await until(() => {
      expect(rows()).toHaveLength(0);
      expect(clear()).toBeNull();
    });
    press('KeyZ', { ctrlKey: true }, need(document.body, '[data-testid="history-popover"]'));
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toContain(w().web.shared.ui.toast.nothingToUndo);
    });
  });
});

describe('the dot by the history icon', () => {
  it('is not drawn on an empty list, and is drawn anew by every record and every flip', async () => {
    const one = await open();
    const dot = (): Element | null => one.root.querySelector('[data-testid="history-ping"]');
    expect(dot()).toBeNull();

    recordAct({ mark: 'setting', label: 'Перше', undo: vi.fn(), redo: vi.fn() });
    await until(() => {
      expect(dot()).not.toBeNull();
    });
    const first = dot();

    recordAct({ mark: 'setting', label: 'Друге', undo: vi.fn(), redo: vi.fn() });
    await until(() => {
      expect(dot()).not.toBe(first);
    });
    const second = dot();

    await useActStore().flipLatest('undo');
    await until(() => {
      expect(dot()).not.toBe(second);
    });
  });
});
