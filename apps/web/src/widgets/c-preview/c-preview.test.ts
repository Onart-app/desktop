import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { CToastHost } from '../../shared/ui/index.ts';
import { A, B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { button, mounted, press, pressOn, text, toastTexts } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

/** Mounts the preview on `frameId` over a fake studio and waits until the frame's info is drawn. */
const open = async (frameId: FrameId | null, options?: Parameters<typeof fakePreviewStudio>[0]) => {
  const studio = fakePreviewStudio(options);
  const view = mountPreview(studio.client, frameId, PREVIEW_IDS);
  mounted.push(view.wrapper);
  if (frameId !== null) {
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
  }
  return { ...studio, ...view };
};

const writeText = vi.fn(() => Promise.resolve());
let toastHost: ReturnType<typeof mount<typeof CToastHost>>;

beforeEach(() => {
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  toastHost = mount(CToastHost, { attachTo: document.body });
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  toastHost.unmount();
  writeText.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the preview modal', () => {
  it('shows what the model got only when it differs, and no negative block for an empty negative', async () => {
    const same = await open(A);
    expect(same.wrapper.find('[data-testid="preview-sent"]').exists()).toBe(false);
    const other = await open(A, {
      over: { promptResolved: 'a fox in snow, 8k', negative: '' },
    });
    expect(text(other.wrapper, 'preview-sent')).toContain('a fox in snow, 8k');
    expect(other.wrapper.find('[data-testid="preview-negative"]').exists()).toBe(false);
    expect(same.wrapper.find('[data-testid="preview-negative"]').exists()).toBe(true);
  });

  it('copies a value with one click', async () => {
    const { wrapper } = await open(A);
    await button(wrapper, 'Копіювати промт').trigger('click');
    await until(() => {
      expect(writeText).toHaveBeenCalledWith('a fox in snow');
    });
    await button(wrapper, 'Копіювати: Сид').trigger('click');
    await until(() => {
      expect(writeText).toHaveBeenLastCalledWith('4242');
    });
    expect(toastTexts()).toContain(
      w().web.widgets.cPreview.copy.done(w().web.widgets.cPreview.block.seedCopy),
    );
  });

  it('steps through the gallery order with ← and →, and stops at the ends', async () => {
    const { wrapper } = await open(B);
    press('ArrowRight');
    press('ArrowLeft');
    expect(wrapper.emitted('open')).toEqual([[C], [A]]);
    const first = await open(A);
    expect(
      first.wrapper
        .find(`button[aria-label="${w().web.shared.ui.imageStage.previousFrame}"]`)
        .exists(),
    ).toBe(false);
    press('ArrowLeft');
    expect(first.wrapper.emitted('open')).toBeUndefined();
  });

  it('closes on Esc and on the backdrop, and takes the key from the page behind', async () => {
    const { wrapper } = await open(A);
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    const event = press('Escape');
    window.removeEventListener('keydown', behind);
    expect(event.defaultPrevented).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    await wrapper.find('[data-testid="preview-backdrop"]').trigger('click');
    await button(wrapper, 'Закрити').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(3);
  });

  describe('a key aimed at something else', () => {
    let outside: HTMLElement;
    beforeEach(() => {
      outside = document.createElement('div');
      document.body.append(outside);
    });
    afterEach(() => {
      outside.remove();
    });
    /** An element of the page outside the dialog: a top-bar button, or a control in a layer drawn above the preview. */
    const control = (layer?: string): HTMLButtonElement => {
      const item = document.createElement('button');
      const host = document.createElement('div');
      if (layer !== undefined) {
        host.setAttribute('role', layer);
      }
      host.append(item);
      outside.append(host);
      return item;
    };

    it('leaves Space and Enter on a top-bar button to the button, and does not close', async () => {
      const { wrapper } = await open(A);
      const gear = control();
      for (const code of ['Space', 'Enter']) {
        expect(pressOn(gear, code).defaultPrevented, code).toBe(false);
      }
      expect(wrapper.emitted('close')).toBeUndefined();
    });

    it("keeps the arrows and Esc the preview's when focus sits on that button (the gear after the settings close)", async () => {
      const { wrapper } = await open(B);
      const gear = control();
      expect(pressOn(gear, 'ArrowRight').defaultPrevented).toBe(true);
      expect(wrapper.emitted('open')).toEqual([[C]]);
      pressOn(gear, 'Escape');
      expect(wrapper.emitted('close')).toHaveLength(1);
    });

    it('gives every key inside a popover, a menu or a question to that layer: Esc closes only the popover', async () => {
      const { wrapper } = await open(B);
      for (const layer of ['dialog', 'menu', 'alertdialog']) {
        for (const code of ['Escape', 'ArrowRight', 'Space', 'KeyP']) {
          expect(pressOn(control(layer), code).defaultPrevented, `${layer} ${code}`).toBe(false);
        }
      }
      expect(wrapper.emitted('close')).toBeUndefined();
      expect(wrapper.emitted('open')).toBeUndefined();
    });

    it('does not open on Space aimed at a layer either, while closed', async () => {
      const { wrapper, store } = await open(null);
      store.setHovered(C);
      expect(pressOn(control('dialog'), 'Space').defaultPrevented).toBe(false);
      expect(wrapper.emitted('open')).toBeUndefined();
      pressOn(document.body, 'Space');
      await until(() => {
        expect(wrapper.emitted('open')).toEqual([[C]]);
      });
    });
  });

  it('opens on Space for the tile under the pointer, else for the selection', async () => {
    const { wrapper, store } = await open(null);
    press('Space');
    expect(wrapper.emitted('open')).toBeUndefined();
    store.setHovered(C);
    press('Space');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    store.select([B]);
    store.setHovered(null);
    press('Space');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C], [B]]);
    });
  });

  it("opens the comparison on Space with two frames selected: A the earlier one in the gallery's order", async () => {
    const { wrapper, store } = await open(null);
    store.select([C, A]);
    press('Space');
    expect(wrapper.emitted('open')).toEqual([[A, C]]);
  });

  it('leaves Space alone in a text field', async () => {
    const { wrapper, store } = await open(null);
    store.setHovered(C);
    const field = document.createElement('textarea');
    document.body.append(field);
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
    );
    field.remove();
    expect(wrapper.emitted('open')).toBeUndefined();
  });

  it('links a child frame back to its parent', async () => {
    const child = await open(B, { over: { parentId: A } });
    await child.wrapper
      .find('[data-testid="preview-refs"] [data-testid="ref-circle"] button')
      .trigger('click');
    expect(child.wrapper.emitted('open')).toEqual([[A]]);
    const root = await open(A);
    expect(root.wrapper.find('[data-testid="preview-row-refs"]').exists()).toBe(false);
  });

  it('leaves focus on the dialog after a mouse press on a button, so Space still switches «На всю область»', async () => {
    const { wrapper } = await open(A);
    const like = button(wrapper, 'Подобається');
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    like.element.dispatchEvent(down);
    await like.trigger('click');
    expect(down.defaultPrevented).toBe(true);
    const dialog = wrapper.find('[role="dialog"]').element;
    expect(document.activeElement).toBe(dialog);
    const space = (): void => {
      dialog.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
      );
    };
    space();
    await until(() => wrapper.find('.c-preview__box_full').exists());
    // back to the normal view, so the remembered view does not leak into the next test
    space();
    await until(() => !wrapper.find('.c-preview__box_full').exists());
    expect(wrapper.emitted('close')).toBeUndefined();
  });
});
