import { w } from '../../shared/i18n/index.ts';

import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { GeneratedFrame, PostProcessKind } from '@onart/contracts';

/** The actions of the frame menu that act on the open frame: «Відкрити», «Виділити все», the order rows, «Залишити лише цей» and «Контактний аркуш» are not the viewer's. */
export type OpenFrameAction = Exclude<
  FrameActionId,
  'open' | 'select-all' | 'to-start' | 'to-end' | 'sheet' | 'keep-only'
>;

/** What the action table calls: the viewer's handlers, each bound to the open frame. */
export interface FrameDoHandlers {
  /** Runs the gallery's action on the open frame, if one is open. */
  runOpen: (action: FrameActionId) => unknown;
  /** Copies a value of the open generated frame, with the name the toast gives it. */
  copyOf: (what: string, value: (open: GeneratedFrame) => string) => void;
  /** Runs a procedure on the open frame (`postprocess.run`). */
  process: (kind: PostProcessKind) => unknown;
  /** The other actions, by their ids in the frame menu. */
  by: Pick<
    Record<OpenFrameAction, () => unknown>,
    | 'collect'
    | 'upscale-to'
    | 'other-model'
    | 'uncollect'
    | 'ref'
    | 'prompt'
    | 'params'
    | 'variants'
    | 'describe'
    | 'edit'
    | 'inpaint'
    | 'detail-areas'
    | 'crop'
    | 'comment'
    | 'save'
    | 'move'
    | 'reveal'
    | 'trash'
    | 'restore'
    | 'purge'
  >;
}

/**
 * What each action of the frame menu does, by the menu's own ids (the keys share them). «На початок» and «У кінець» are not here: the
 * viewer has no order of its own to change; nor is «Контактний аркуш», which needs two frames.
 */
export function frameDoTable(h: FrameDoHandlers): Record<OpenFrameAction, () => unknown> {
  return {
    ...h.by,
    'open-in-project': () => h.runOpen('open-in-project'),
    'compare-original': () => h.runOpen('compare-original'),
    detail: () => h.runOpen('detail'),
    upscale: () => h.process('upscale-2048'),
    cutout: () => h.process('cutout'),
    whiten: () => h.process('whiten'),
    clean: () => h.process('restore'),
    // the PNG goes to the clipboard from the key or the click itself (`clipboard.write` is called before the first await)
    'copy-image': () => h.runOpen('copy-image'),
    'copy-prompt': () => {
      h.copyOf(w().web.widgets.cPreview.block.promptCopy, (open) => open.prompt);
    },
    'copy-seed': () => {
      h.copyOf(w().web.widgets.cPreview.block.seedCopy, (open) => String(open.seed));
    },
    duplicate: () => h.runOpen('duplicate'),
    like: () => h.runOpen('like'),
    dislike: () => h.runOpen('dislike'),
    favorite: () => h.runOpen('favorite'),
  };
}
