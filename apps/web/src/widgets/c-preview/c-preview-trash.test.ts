import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { setHost } from '../../testing/host.ts';
import { stubView } from '../../testing/stub-view.ts';
import { A, B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { barLabels, openPhone, setupPhone } from './phone-dom.ts';
import { button, mounted, moreRows, press } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

/** Mounts the preview on a frame that is in the trash (as the gallery's «Кошик» opens it) and waits for its info. */
const open = async (frameId: FrameId, options: Parameters<typeof fakePreviewStudio>[0] = {}) => {
  const studio = fakePreviewStudio({ ...options, over: { ...options.over, status: 'trashed' } });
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

/** «Відновити» asks where to every time: waits for the question, checks it names the frame's project and says yes. */
async function confirmRestore(): Promise<void> {
  await until(() => {
    expect(confirmDialog()?.textContent).toContain(
      w().web.features.frameActions.placeQuestion(w().common.restore, 1),
    );
  });
  expect(confirmDialog()?.textContent).toContain('Sandbox');
  confirmButton().click();
}

/** The selector of the viewer's «like» button. */
const likeButton = (): string => `button[aria-label="${w().web.widgets.cPreview.like}"]`;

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

describe('the preview of a frame in the trash', () => {
  it('refuses what makes a frame, keeps the prompt to the field, and has no votes or comment', async () => {
    const { wrapper } = await open(B);
    for (const refused of ['У референси', 'Деталізувати', 'Вирізати фон']) {
      expect(button(wrapper, refused).attributes('aria-disabled')).toBe('true');
    }
    expect(
      button(wrapper, w().web.features.frameActions.rows.prompt).attributes('aria-disabled'),
    ).toBeUndefined();
    expect(wrapper.find(likeButton()).exists()).toBe(false);
    expect(wrapper.find('[data-testid="preview-comment"]').exists()).toBe(false);
  });

  it('restores from the bar after the question where to, and steps to the next frame, with no second trash call', async () => {
    const { wrapper, calls } = await open(B);
    await button(wrapper, 'Відновити').trigger('click');
    expect(calls.restore).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toBeUndefined();
    await confirmRestore();
    await until(() => {
      expect(calls.restore).toHaveBeenCalledWith(expect.objectContaining({ ids: [B] }));
    });
    expect(wrapper.emitted('open')).toEqual([[C]]);
    expect(calls.trash).not.toHaveBeenCalled();
  });

  it('asks once before it deletes for good, then purges and steps on', async () => {
    const { wrapper, calls } = await open(B);
    (await moreRows(wrapper)).at(-1)?.click();
    await until(() => {
      expect(confirmDialog()).not.toBeNull();
    });
    expect(confirmDialog()?.textContent).toContain(
      w().web.features.frameActions.purgeQuestion(
        w().web.features.frameActions.rows.purge,
        1,
        false,
        0,
      ),
    );
    expect(calls.purge).not.toHaveBeenCalled();

    confirmButton().click();
    await until(() => {
      expect(calls.purge).toHaveBeenCalledWith({ ids: [B] });
    });
    expect(wrapper.emitted('open')).toEqual([[C]]);
    expect(confirmDialog()).toBeNull();
  });

  it('asks the same question on Del, and Esc in the question leaves the preview open', async () => {
    const { wrapper, calls } = await open(B);
    expect(press('Delete').defaultPrevented).toBe(true);
    await until(() => {
      expect(confirmDialog()).not.toBeNull();
    });
    expect(calls.trash).not.toHaveBeenCalled();

    confirmDialog()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    await until(() => {
      expect(confirmDialog()).toBeNull();
    });
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(calls.purge).not.toHaveBeenCalled();
  });

  it('restores on U, and swallows the keys of what a trashed frame cannot do', async () => {
    const { wrapper, calls, intents } = await open(B);
    for (const code of ['KeyP', 'KeyR', 'KeyE', 'KeyD', 'Digit2', 'KeyB', 'KeyC']) {
      expect(press(code).defaultPrevented).toBe(true);
    }
    expect(calls.vote).not.toHaveBeenCalled();
    expect(calls.run).not.toHaveBeenCalled();
    expect(intents).toEqual([]);

    press('KeyU');
    await confirmRestore();
    await until(() => {
      expect(calls.restore).toHaveBeenCalledWith(expect.objectContaining({ ids: [B] }));
    });
    expect(wrapper.emitted('open')).toEqual([[C]]);
  });

  it('has the trash menu on a right click: «Відновити», then red «Видалити назавжди», no votes', async () => {
    const { wrapper } = await open(B);
    await wrapper.find('[data-testid="preview-image"]').trigger('contextmenu');
    const rows = [...document.body.querySelectorAll('[role="menuitem"]')].map((row) =>
      row.textContent.replaceAll(/\s+/g, ' ').trim(),
    );
    expect(rows.at(-2)).toContain(w().common.restore);
    expect(rows.at(-1)).toContain(w().web.features.frameActions.rows.purge);
    expect(rows.join('|')).not.toContain(w().web.widgets.cPreview.like);
    expect(rows.join('|')).not.toContain(w().web.features.frameActions.rows.trash);
  });

  it('offers a guest on the network «Відновити» only: a refused delete button, and Del does nothing', async () => {
    setHost('192.168.1.20');
    const { wrapper, calls } = await open(B);
    expect(wrapper.find(`button[aria-label="${w().common.restore}"]`).exists()).toBe(true);
    expect((await moreRows(wrapper)).at(-1)?.getAttribute('aria-disabled')).toBe('true');
    expect(press('Delete').defaultPrevented).toBe(true);
    expect(confirmDialog()).toBeNull();
    expect(calls.trash).not.toHaveBeenCalled();
    expect(calls.purge).not.toHaveBeenCalled();
  });

  it('leaves an active frame alone: U does nothing and the usual bar stays', async () => {
    const studio = fakePreviewStudio();
    const view = mountPreview(studio.client, A, PREVIEW_IDS);
    mounted.push(view.wrapper);
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
    press('KeyU');
    expect(studio.calls.restore).not.toHaveBeenCalled();
    expect(view.wrapper.find(likeButton()).exists()).toBe(true);
    expect(view.wrapper.find('[data-testid="preview-trash-actions"]').exists()).toBe(false);
  });
});

describe('the phone preview of a frame in the trash', () => {
  setupPhone(stubView);

  it('restores from the phone bar after the question, and steps on', async () => {
    const studio = fakePreviewStudio({ over: { status: 'trashed' } });
    const view = await openPhone(studio, B, PREVIEW_IDS);
    await button(view.wrapper, 'Відновити').trigger('click');
    await confirmRestore();
    await until(() => {
      expect(studio.calls.restore).toHaveBeenCalledWith(expect.objectContaining({ ids: [B] }));
    });
    expect(view.wrapper.emitted('open')).toEqual([[C]]);
  });

  it('gives a guest only «Промт у поле» and «Відновити»', async () => {
    setHost('192.168.1.20');
    const studio = fakePreviewStudio({ over: { status: 'trashed' } });
    const view = await openPhone(studio, B, PREVIEW_IDS);
    expect(barLabels(view)).toEqual([
      w().web.features.frameActions.rows.prompt,
      w().common.restore,
      w().common.more,
    ]);
  });
});
