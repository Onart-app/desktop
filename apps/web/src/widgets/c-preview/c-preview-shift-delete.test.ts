import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { setHost } from '../../testing/host.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted, press } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { FrameId } from '@onart/contracts';

/**
 * Shift deletes for good in the viewer: its right-click menu and Shift+Del ask once, then delete the open frame
 * for good in one call and step to the next frame as a trash does; with no Shift the same doors trash. Off the PC Shift changes nothing.
 */
const open = async (frameId: FrameId) => {
  const studio = fakePreviewStudio();
  const view = mountPreview(studio.client, frameId, PREVIEW_IDS);
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
  });
  return { ...studio, ...view };
};

const confirmDialog = (): Element | null => document.body.querySelector('[role="alertdialog"]');
const confirmButton = (): HTMLElement => {
  const found = document.body.querySelector<HTMLElement>('[data-testid="confirm-action"]');
  if (found === null) {
    throw new Error('no confirm button');
  }
  return found;
};
const menuRows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-menu-row]'),
];
/** Right-clicks the picture; `shiftKey` is the Shift held while it is done, which the menu must know the moment it opens. */
const openMenu = async (wrapper: Awaited<ReturnType<typeof open>>['wrapper'], shiftKey = false) => {
  await wrapper
    .find('[data-testid="preview-image"]')
    .trigger('contextmenu', { clientX: 40, clientY: 50, shiftKey });
  await until(() => {
    expect(menuRows().length).toBeGreaterThan(0);
  });
};
/** The strip's trash button: it reads «Видалити назавжди» while Shift is held. */
const lastRow = (): HTMLElement => {
  const row = document.querySelector<HTMLElement>('.c-menu__strip [data-menu-value="trash"]');
  if (row === null) {
    throw new Error('no menu');
  }
  return row;
};

let toastHost: ReturnType<typeof mount<typeof CToastHost>>;
beforeEach(() => {
  toastHost = mount(CToastHost, { attachTo: document.body });
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  toastHost.unmount();
  clearToasts();
  for (const leftover of document.body.querySelectorAll('[role="alertdialog"]')) {
    leftover.remove();
  }
  setHost('localhost');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the viewer’s menu', () => {
  it('trashes a row with no Shift', async () => {
    const { wrapper, calls } = await open(A);
    await openMenu(wrapper);
    expect(lastRow().getAttribute('aria-label')).toContain(
      w().web.features.frameActions.rows.trash,
    );

    lastRow().click();

    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [A] });
    });
    expect(confirmDialog()).toBeNull();
    expect(calls.purge).not.toHaveBeenCalled();
  });

  it('with Shift reads «Видалити назавжди», asks, and deletes the open frame for good and steps on', async () => {
    const { wrapper, calls } = await open(A);
    await openMenu(wrapper, true);
    await until(() => {
      expect(lastRow().getAttribute('aria-label')).toContain(
        w().web.features.frameActions.rows.purge,
      );
    });

    lastRow().dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }));

    await until(() => {
      expect(confirmDialog()?.textContent).toContain(
        w().web.features.frameActions.purgeQuestion(
          w().web.features.frameActions.rows.purge,
          1,
          false,
          0,
        ),
      );
    });
    expect(calls.trash).not.toHaveBeenCalled();
    expect(calls.purge).not.toHaveBeenCalled();
    confirmButton().click();
    await until(() => {
      expect(calls.purge).toHaveBeenCalledWith({ ids: [A], active: true });
    });
    expect(calls.trash).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toEqual([[B]]);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', shiftKey: false }));
  });
});

describe('the viewer’s keys', () => {
  it('Shift+Del asks once, and Esc leaves the frame where it was', async () => {
    const { wrapper, calls } = await open(A);

    expect(press('Delete', { shiftKey: true }).defaultPrevented).toBe(true);
    await until(() => {
      expect(confirmDialog()).not.toBeNull();
    });
    expect(calls.trash).not.toHaveBeenCalled();
    expect(calls.purge).not.toHaveBeenCalled();

    confirmDialog()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    await until(() => {
      expect(confirmDialog()).toBeNull();
    });
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(calls.purge).not.toHaveBeenCalled();
  });

  it('Shift+Del and a yes delete it for good', async () => {
    const { wrapper, calls } = await open(A);

    press('Delete', { shiftKey: true });
    await until(() => {
      expect(confirmDialog()).not.toBeNull();
    });
    confirmButton().click();

    await until(() => {
      expect(calls.purge).toHaveBeenCalledWith({ ids: [A], active: true });
    });
    expect(calls.trash).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toEqual([[B]]);
  });

  it('off the PC Shift changes nothing: Shift+Del trashes like Del', async () => {
    setHost('192.168.1.20');
    const { calls } = await open(A);

    press('Delete', { shiftKey: true });

    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [A] });
    });
    expect(confirmDialog()).toBeNull();
    expect(calls.purge).not.toHaveBeenCalled();
  });
});
