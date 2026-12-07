import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { button, keyNameOf, mounted, press, toastTexts } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

/** Mounts the preview on `frameId` over a fake studio and waits until the frame's info is drawn. */
const open = async (
  frameId: FrameId,
  options?: Parameters<typeof fakePreviewStudio>[0],
  prepare?: (studio: ReturnType<typeof fakePreviewStudio>) => void,
) => {
  const studio = fakePreviewStudio(options);
  prepare?.(studio);
  const view = mountPreview(studio.client, frameId, PREVIEW_IDS);
  mounted.push(view.wrapper);
  await until(() => {
    expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
  });
  return { ...studio, ...view };
};

const field = (): HTMLTextAreaElement => {
  const found = document.body.querySelector<HTMLTextAreaElement>(
    '[data-testid="preview-comment"] textarea',
  );
  if (found === null) {
    throw new Error('no comment field');
  }
  return found;
};

/** Types `value` into the field the way a keyboard would: focus, then an input event. */
const type = (textarea: HTMLTextAreaElement, value: string): void => {
  textarea.focus();
  textarea.value = value;
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
};

const keydown = (target: Element, code: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: keyNameOf(code),
    code,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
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
  vi.restoreAllMocks();
});

describe('the comment block of the preview', () => {
  it('saves the trimmed text when the field loses focus', async () => {
    const view = await open(A);
    type(field(), '  warmer light  ');
    expect(view.calls.comment).not.toHaveBeenCalled();
    field().blur();
    await until(() => {
      expect(view.calls.comment).toHaveBeenCalledWith({ id: A, comment: 'warmer light' });
    });
    await until(() => {
      expect(field().value).toBe('warmer light');
    });
    // a success shows itself: no toast
    expect(toastTexts()).toEqual([]);
  });

  it('sends nothing when the text did not change', async () => {
    const view = await open(A, { over: { comment: 'same' } });
    field().focus();
    field().blur();
    type(field(), '  same ');
    await view.wrapper.vm.$nextTick();
    field().blur();
    await view.wrapper.vm.$nextTick();
    expect(view.calls.comment).not.toHaveBeenCalled();
    expect(field().value).toBe('same');
  });

  it('saves on Ctrl+Enter and leaves the field, and the key goes no further', async () => {
    const view = await open(A);
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    type(field(), 'crop tighter');
    const event = keydown(field(), 'Enter', { ctrlKey: true });
    window.removeEventListener('keydown', seen);
    expect(event.defaultPrevented).toBe(true);
    expect(seen).not.toHaveBeenCalled();
    await until(() => {
      expect(view.calls.comment).toHaveBeenCalledWith({ id: A, comment: 'crop tighter' });
    });
    expect(document.activeElement).not.toBe(field());
  });

  it('forgets the edit on Esc and does not close the preview', async () => {
    const view = await open(A, { over: { comment: 'kept' } });
    type(field(), 'half-typed');
    await view.wrapper.vm.$nextTick();
    const event = keydown(field(), 'Escape');
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(field().value).toBe('kept');
    });
    expect(view.calls.comment).not.toHaveBeenCalled();
    expect(view.wrapper.emitted('close')).toBeUndefined();
    // the next Esc, with focus out of the field, closes as ever
    press('Escape');
    expect(view.wrapper.emitted('close')).toHaveLength(1);
  });

  it('deletes with the ✕ and offers «Скасувати», which writes the text back', async () => {
    const view = await open(A, { over: { comment: 'less red' } });
    await button(view.wrapper, 'Видалити коментар').trigger('click');
    await until(() => {
      expect(view.calls.comment).toHaveBeenCalledWith({ id: A, comment: null });
    });
    await until(() => {
      expect(toastTexts()).toEqual([
        `${w().web.features.frameActions.commentDeleted}${w().common.undo}`,
      ]);
    });
    expect(field().value).toBe('');
    const undo = document.body.querySelector<HTMLElement>('.c-toast__undo');
    undo?.click();
    await until(() => {
      expect(view.calls.comment).toHaveBeenLastCalledWith({ id: A, comment: 'less red' });
    });
    await until(() => {
      expect(field().value).toBe('less red');
    });
  });

  it('deletes once, with one toast, when the ✕ is followed by a blur', async () => {
    const view = await open(A, { over: { comment: 'less red' } });
    field().focus();
    await button(view.wrapper, 'Видалити коментар').trigger('click');
    field().blur();
    await until(() => {
      expect(toastTexts()).toHaveLength(1);
    });
    expect(view.calls.comment).toHaveBeenCalledTimes(1);
  });

  it('tells a failure in a toast and keeps the text', async () => {
    const view = await open(A);
    view.calls.comment.mockRejectedValueOnce(new Error('down'));
    type(field(), 'will fail');
    field().blur();
    await until(() => {
      expect(toastTexts()).toEqual([w().web.features.frameActions.commentSaveFailed]);
    });
    expect(field().value).toBe('will fail');
  });

  it('shows the other frame’s own comment after a step', async () => {
    const view = await open(A, { over: { comment: 'a' } }, (studio) => {
      studio.frames.set(B, frameFixture(B, { comment: 'second' }));
    });
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(field().value).toBe('second');
    });
  });
});

describe('asking for the comment', () => {
  it('does not take C while the user is typing in the field', async () => {
    const view = await open(A);
    field().focus();
    const event = keydown(field(), 'KeyC');
    expect(event.defaultPrevented).toBe(false);
    expect(view.wrapper.emitted('close')).toBeUndefined();
  });

  it('asks for another frame to be shown first, then focuses its field', async () => {
    const view = await open(A);
    view.store.emit({ kind: 'comment', id: B });
    expect(view.wrapper.emitted('open')).toEqual([[B]]);
    await view.wrapper.setProps({ frameId: B });
    await until(() => {
      expect(document.activeElement).toBe(field());
    });
  });
});
