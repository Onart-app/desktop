import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { framesWord } from '../../shared/lib/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { A, B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { refusal } from '../../testing/fake-refusal.ts';
import { until } from '../../testing/until.ts';
import { mounted, press, toastTexts, openPreview } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { FrameId } from '@onart/contracts';

const open = (frameId: FrameId | null) => openPreview(fakePreviewStudio(), frameId, PREVIEW_IDS);

/** The toast of one frame sent to the trash. */
const trashed = (): string => w().web.features.frameActions.inTrashFrames(framesWord(1));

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
  vi.restoreAllMocks();
});

describe('culling', () => {
  it('puts the frame in the trash on Del, with an undo toast, and moves to the next one', async () => {
    const { wrapper, calls } = await open(B);
    press('Delete');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
    });
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    await until(() => {
      expect(toastTexts().join('|')).toContain(trashed());
    });
    expect(document.body.textContent).toContain(w().common.undo);
  });

  it('stays on the frame when the studio refuses the trash (a job reads it) and says why, and moves on once it goes', async () => {
    const { wrapper, calls } = await open(B);
    calls.trash.mockRejectedValueOnce(refusal({ code: 'CONFLICT', reason: 'in-use' }));
    press('Delete');
    await until(() => {
      expect(toastTexts().join('|')).not.toBe('');
    });
    expect(toastTexts().join('|')).not.toContain(trashed());
    expect(wrapper.emitted('open')).toBeUndefined();
    expect(wrapper.emitted('close')).toBeUndefined();

    press('Delete');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
  });

  it('comes back to the frame its undo restores, while the viewer is still on the one it stepped to', async () => {
    const { wrapper, calls, queryClient } = await open(B);
    press('Delete');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    await wrapper.setProps({ frameId: C });
    await until(() => {
      expect(toastTexts().join('|')).toContain(trashed());
    });
    // the event stream makes the cache read the frame again after each act
    await queryClient.invalidateQueries();
    [...document.body.querySelectorAll('button')]
      .find((item) => item.textContent.trim() === 'Скасувати')
      ?.click();
    await until(() => {
      expect(calls.restore).toHaveBeenCalled();
    });
    await queryClient.invalidateQueries();
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C], [B]]);
    });
  });

  it('selects the frame again with the undo and writes no order: the studio keeps its place', async () => {
    const { wrapper, calls, store } = await open(B);
    store.setOrder(PREVIEW_IDS);
    store.select([B]);
    press('Delete');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    await wrapper.setProps({ frameId: C });
    await until(() => {
      expect(toastTexts().join('|')).toContain(trashed());
    });
    store.clear();
    [...document.body.querySelectorAll('button')]
      .find((item) => item.textContent.trim() === 'Скасувати')
      ?.click();
    await until(() => {
      expect(calls.restore).toHaveBeenCalled();
    });
    await until(() => {
      expect(store.selected).toEqual([B]);
    });
    expect(calls.order).not.toHaveBeenCalled();
    expect(wrapper.emitted('open')).toEqual([[C], [B]]);
  });

  it('is not moved by a restore that is not the undo of its own toast', async () => {
    const { wrapper, calls, queryClient } = await open(B);
    press('Delete');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    await wrapper.setProps({ frameId: C });
    await queryClient.invalidateQueries();
    // an agent, or the trash view, restores it
    await calls.restore({ ids: [B] });
    await queryClient.invalidateQueries();
    await until(() => {
      expect(calls.restore).toHaveBeenCalledTimes(1);
    });
    expect(wrapper.emitted('open')).toEqual([[C]]);
  });

  it('stays where it is when the undo comes after the viewer moved on', async () => {
    const { wrapper, calls } = await open(B);
    press('Delete');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    await wrapper.setProps({ frameId: A });
    await until(() => {
      expect(toastTexts().join('|')).toContain(trashed());
    });
    [...document.body.querySelectorAll('button')]
      .find((item) => item.textContent.trim() === 'Скасувати')
      ?.click();
    await until(() => {
      expect(calls.restore).toHaveBeenCalled();
    });
    expect(wrapper.emitted('open')).toEqual([[C]]);
  });

  it('steps back from the last frame', async () => {
    const { wrapper } = await open(C);
    press('Delete');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[B]]);
    });
  });

  it('closes when the trashed frame was the only one', async () => {
    const studio = fakePreviewStudio();
    const view = mountPreview(studio.client, A, [A]);
    mounted.push(view.wrapper);
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
    press('Delete');
    await until(() => {
      expect(view.wrapper.emitted('close')).toHaveLength(1);
    });
    expect(view.wrapper.emitted('open')).toBeUndefined();
  });
});
