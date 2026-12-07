import { describe, expect, it, vi } from 'vitest';

import { PENCIL, demoStudio } from '../testing/loras-studio.ts';
import { click } from './gallery-harness.ts';
import { detailReady, needIn, openLoras, rowsDrawn, useLorasHarness } from './loras-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useLorasHarness();

const tiles = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-testid="hub-strip-tile"]'),
];
/** The tile of picture `index`, or a failure that names it. */
function tile(index: number): HTMLElement {
  const found = tiles()[index];
  if (found === undefined) {
    throw new Error(`no tile ${String(index)}`);
  }
  return found;
}
const inert = (): boolean => onPage('.p-settings__main').hasAttribute('inert');

async function openDetail(): Promise<ReturnType<typeof demoStudio>> {
  const studio = demoStudio();
  await openLoras(studio);
  await rowsDrawn(3);
  click(needIn(PENCIL, 'lora-name'));
  await detailReady();
  return studio;
}

describe('the «LoRA» card’s pictures', () => {
  it('wires the viewer’s close to the ring: a mouse «Назад» focuses the tile without it, Esc with it', async () => {
    await openDetail();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      click(tile(1));
      await until(() => {
        expect(find('[data-testid="viewer-back"]')).not.toBeNull();
      });
      const back = onPage('[data-testid="viewer-back"]');
      back.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      click(back);
      await until(() => {
        expect(inert()).toBe(false);
      });
      await until(() => {
        expect(focus).toHaveBeenLastCalledWith({ focusVisible: false });
      });
      click(tile(1));
      await until(() => {
        expect(find('[data-testid="image-viewer"]')).not.toBeNull();
      });
      onPage('[data-testid="image-viewer"]').dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
      await until(() => {
        expect(inert()).toBe(false);
      });
      await until(() => {
        expect(focus).toHaveBeenLastCalledWith({ focusVisible: true });
      });
    } finally {
      focus.mockRestore();
    }
  });

  it('closes by itself when the card goes back to the list', async () => {
    await openDetail();
    click(tile(0));
    await until(() => {
      expect(inert()).toBe(true);
    });
    // ← is inert behind a viewer, but a script may still send the detail back: its viewer goes with it
    click(onPage('[data-testid="lora-back"]'));
    await until(() => {
      expect(find('[data-testid="lora-detail"]')).toBeNull();
    });
    expect(inert()).toBe(false);
  });

  it('closes when the section changes under it', async () => {
    const studio = demoStudio();
    const m = await openLoras(studio);
    await rowsDrawn(3);
    click(needIn(PENCIL, 'lora-name'));
    await detailReady();
    click(tile(0));
    await until(() => {
      expect(inert()).toBe(true);
    });
    await m.router.push({ query: { ...m.router.currentRoute.value.query, settings: 'models' } });
    await until(() => {
      expect(find('[data-testid="lora-detail"]')).toBeNull();
    });
    expect(inert()).toBe(false);
  });

  it('keeps Esc away from the card while a viewer shows, and a key outside it returns to the viewer', async () => {
    await openDetail();
    click(tile(0));
    await until(() => {
      expect(inert()).toBe(true);
    });
    // the viewer in the layer: the window does not close on a key outside it
    await until(() => {
      expect(find('[data-testid="image-viewer"]')).not.toBeNull();
    });
    const viewer = onPage('[data-testid="image-viewer"]');
    const box = onPage('[data-settings-modal]');
    box.focus();
    const event = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    box.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(viewer);
    expect(find('[data-settings-modal]')).not.toBeNull();
    expect(find('[data-testid="lora-detail"]')).not.toBeNull();
    // and the same for a key that fell to the body
    box.focus();
    const lost = new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(lost);
    expect(document.activeElement).toBe(viewer);
    expect(find('[data-settings-modal]')).not.toBeNull();
    expect(find('[data-testid="lora-detail"]')).not.toBeNull();
  });
});
