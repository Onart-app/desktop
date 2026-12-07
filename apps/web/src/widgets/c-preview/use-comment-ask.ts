import { nextTick, ref, watch } from 'vue';

import { useFrameComment } from '../../features/frame-actions/index.ts';

import type { Frame } from '@onart/contracts';
import type { Ref } from 'vue';

/** What the comment field reads of the viewer and asks of it. */
export interface CommentAskSource {
  /** The open frame, once it is loaded. */
  frame: Readonly<Ref<Frame | undefined>>;
  /** The comment the open frame carries now (the card's main reads it). */
  comment: () => string | null | undefined;
  /** The phone: the field lives in the info sheet. */
  phone: Readonly<Ref<boolean>>;
  /** The phone's info sheet is open. */
  info: () => boolean;
  /** The dialog, which holds the field. */
  box: Readonly<Ref<HTMLElement | null>>;
  /** «На всю область» is on: the field lives in the side panel. */
  fullArea: Readonly<Ref<boolean>>;
  /** Back to the normal view (remembered like a press of Space). */
  leaveFull: () => void;
  /** The phone's info sheet asks to open. */
  openInfo: () => void;
}

/**
 * The user's comment on the open frame (the info panel's first block): saving and removing it, and «Коментар…» and C, which put the caret
 * into the field (on the phone the info sheet opens first, in «На всю область» the normal view). Asked before the frame or the sheet
 * is there, the wish (`wanted`) waits for them.
 */
export function useCommentAsk(source: CommentAskSource) {
  const { frame, phone, box } = source;
  const comments = useFrameComment();
  const wanted = ref(false);

  function save(text: string): void {
    if (frame.value !== undefined) {
      void comments.save(frame.value.id, text, source.comment());
    }
  }

  function remove(): void {
    const open = frame.value;
    if (open !== undefined) {
      void comments.remove(open.id, source.comment() ?? '');
    }
  }

  /**
   * Brings the wish about once the frame is loaded: leaves «На всю область», opens the phone's sheet (the route holds the frame by
   * now; a sheet asked for earlier would be pushed from the route as it was and drop the frame), then focuses the field.
   */
  async function focus(): Promise<void> {
    if (!wanted.value || frame.value === undefined) {
      return;
    }
    if (source.fullArea.value) {
      source.leaveFull();
    }
    if (phone.value && !source.info()) {
      source.openInfo();
      return;
    }
    await nextTick();
    const field = box.value?.querySelector<HTMLTextAreaElement>(
      '[data-testid="preview-comment"] textarea',
    );
    if (field !== null && field !== undefined) {
      wanted.value = false;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }

  function ask(): void {
    wanted.value = true;
    void focus();
  }

  watch([frame, source.info], () => void focus());

  return { wanted, save, remove, ask };
}
