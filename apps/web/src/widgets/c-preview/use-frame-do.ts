import {
  isFrameAction,
  requestlessAction,
  viewAction,
} from '../../features/frame-actions/index.ts';
import { frameDoTable } from './preview-do.ts';
import { previewKeyAction } from './preview-keys.ts';

import { isGeneratedFrame } from '@onart/contracts';

import type { FrameActionId, SelectionActions } from '../../features/frame-actions/index.ts';
import type { MenuPick } from '../../shared/ui/index.ts';
import type { FrameDoHandlers } from './preview-do.ts';
import type { ActionKey } from './preview-keys.ts';
import type { Frame, FrameId, GeneratedFrame, PostProcessKind } from '@onart/contracts';
import type { Ref } from 'vue';

/** What the open frame lets run: the rest of an action's conditions. */
export interface FrameCan {
  /** The frame has a prompt, seed and model (an imported picture or a procedure's frame has none). */
  request: () => boolean;
  /** Deleting for good is for a device that may (the PC alone). */
  purge: boolean;
  /** The frame is below 2048 px on its long side (or not known yet): «Збільшити до 2048» can work on it. */
  upscale: () => boolean;
  /** The parameters panel's model has a mode that repaints an area: «Правити ділянку» can work. */
  inpaint: () => boolean;
  /** The act applies to the open frame but cannot act now (no model of its kind, nothing to whiten): its row says why and its key does nothing. */
  refused: (action: FrameActionId) => boolean;
  /** «Показати в теці» opens Explorer on the PC: another device is not offered it. */
  reveal: boolean;
}

/** What the viewer's actions read of it and call. */
export interface FrameDoSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => Frame | undefined;
  /** The frame is in the trash. */
  trashed: () => boolean;
  /** Shift is held and the device may delete for good. */
  shiftForGood: Readonly<Ref<boolean>>;
  gallery: SelectionActions;
  can: FrameCan;
  /** Copies a value with the name the toast gives it. */
  copy: (what: string, value: string) => void;
  /** Runs a procedure on the open frame. */
  process: (kind: PostProcessKind) => unknown;
  /** The other actions, by their ids in the frame menu. */
  by: FrameDoHandlers['by'];
}

/**
 * What each action of the frame menu does on the open frame (`DO`, by the menu's own ids; the keys share them), whether the open frame
 * lets an action run (an imported picture or a procedure's frame has no prompt, seed or model; deleting for good is for a device that
 * may; a frame of 2048 px or more is not enlarged; another device has no Explorer), and how a menu pick and an action key reach it.
 */
export function useFrameDo(source: FrameDoSource) {
  const { frameId, gallery, can, trashed, shiftForGood } = source;

  /** Copies a value of the open generated frame, with the name the toast gives it (an imported picture has no prompt or seed). */
  function copyOf(what: string, value: (open: GeneratedFrame) => string): void {
    const open = source.frame();
    if (open !== undefined && isGeneratedFrame(open)) {
      source.copy(what, value(open));
    }
  }

  /** Runs the gallery's action on the open frame, if one is open. */
  function runOpen(action: FrameActionId): void {
    const id = frameId();
    if (id !== null) {
      gallery.run(action, [id]);
    }
  }

  const DO = frameDoTable({ runOpen, copyOf, process: source.process, by: source.by });
  const doOf: Partial<Record<FrameActionId, () => unknown>> = DO;

  /** Whether the open frame lets `action` run. */
  function allowed(action: FrameActionId): boolean {
    return (
      (can.request() || requestlessAction(action) !== null) &&
      (action !== 'purge' || can.purge) &&
      (action !== 'upscale' || can.upscale()) &&
      (action !== 'inpaint' || can.inpaint()) &&
      (action !== 'reveal' || can.reveal) &&
      !can.refused(action)
    );
  }

  /**
   * Does what an action key of `preview-keys.ts` asks. An action goes through `viewAction` with the frame's status: in the trash Del
   * deletes for good (not on a device that may not), U restores and the keys of what a trashed frame cannot do are swallowed
   * (the gallery behind must not act on them); on an active frame U does nothing.
   */
  function runKey(key: ActionKey): void {
    const wanted = viewAction(previewKeyAction(key), trashed(), shiftForGood.value);
    // the keys of what the frame cannot do are taken and do nothing
    if (wanted !== null && allowed(wanted)) {
      doOf[wanted]?.();
    }
  }

  /** A pick in the frame menu; Shift on «У кошик» is «Видалити назавжди» where it may be. */
  function onMenuAction(value: string, pick?: MenuPick): void {
    const wanted =
      value === 'trash' && pick?.shift === true && shiftForGood.value ? 'purge' : value;
    if (isFrameAction(wanted) && allowed(wanted)) {
      void doOf[wanted]?.();
    }
  }

  return { DO, runKey, onMenuAction };
}
