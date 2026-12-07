import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubView } from '../../testing/stub-view.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { openPhone, setupPhone } from './phone-dom.ts';
import { button, toastTexts } from './test-dom.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

setupPhone(stubView);

const open = (frameId: FrameId, options?: Parameters<typeof fakePreviewStudio>[0]) =>
  openPhone(fakePreviewStudio(options), frameId, PREVIEW_IDS);

const field = (): HTMLTextAreaElement => {
  const found = document.body.querySelector<HTMLTextAreaElement>(
    '[data-testid="preview-comment"] textarea',
  );
  if (found === null) {
    throw new Error('no comment field');
  }
  return found;
};

describe('the comment in the phone sheet', () => {
  it('saves on blur and deletes with the ✕, with the same toast', async () => {
    const view = await open(A);
    await view.wrapper.setProps({ info: true });
    field().focus();
    field().value = 'cut the left side';
    field().dispatchEvent(new Event('input', { bubbles: true }));
    field().blur();
    await until(() => {
      expect(view.calls.comment).toHaveBeenCalledWith({ id: A, comment: 'cut the left side' });
    });
    await until(() => {
      expect(field().value).toBe('cut the left side');
    });
    await button(view.wrapper, 'Видалити коментар').trigger('click');
    await until(() => {
      expect(view.calls.comment).toHaveBeenLastCalledWith({ id: A, comment: null });
    });
    await until(() => {
      expect(toastTexts()).toEqual([
        `${w().web.features.frameActions.commentDeleted}${w().common.undo}`,
      ]);
    });
  });

  it('opens the sheet and focuses the field when the gallery asks for the comment', async () => {
    const view = await open(B);
    view.store.emit({ kind: 'comment', id: B });
    // the sheet is the route's: the parent is asked to open it, and the field waits for it
    expect(view.wrapper.emitted('info')).toEqual([[true]]);
    expect(document.activeElement).not.toBe(field());
    await view.wrapper.setProps({ info: true });
    await until(() => {
      expect(document.activeElement).toBe(field());
    });
  });
});
