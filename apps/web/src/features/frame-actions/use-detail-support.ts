import { w } from '../../shared/i18n/index.ts';
import { isGeneratedFrame } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { isProcedureMode, refineModeOf } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';
import { frameActionWords } from './frame-menu.ts';
import { useRefining } from './refine-pending.ts';
import { useOnlyFrame } from './use-only-frame.ts';

import type { Frame, FrameId, ModelInfo } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** Why «Деталізувати» cannot work on the selection now: its model cannot, a picture from outside has no prompt in the panel, or its refine is under way. */
export type DetailBlock = 'unsupported' | 'no-prompt' | 'pending';

/** What «Деталізувати» says when it cannot work (the viewer's tooltip) or refuses at the press (its toast), by cause. */
export const DETAIL_WORDS: Readonly<Record<DetailBlock, string>> = {
  get unsupported() {
    return w().web.features.frameActions.detailUnsupported;
  },
  // «Промт із зображення» fills the field; its key is named while the key acts
  get 'no-prompt'() {
    const keys = shortcutKeys('frame.describe');
    return w().web.features.frameActions.describeFirst(frameActionWords('describe').label, keys);
  },
  get pending() {
    return w().web.features.frameActions.detailPending;
  },
};

/** What the open frame, its model and the panel say about «Деталізувати»: the first thing in its way, or null. */
function blockOf(
  open: Frame,
  model: ModelInfo | undefined,
  panelPromptEmpty: boolean,
  pending: boolean,
): DetailBlock | null {
  if (isProcedureMode(open.mode) || refineModeOf(model) === null) {
    return 'unsupported';
  }
  // only a picture from outside takes its prompt from the panel
  if (!isGeneratedFrame(open) && panelPromptEmpty) {
    return 'no-prompt';
  }
  return pending ? 'pending' : null;
}

/**
 * Why «Деталізувати» cannot work on the selection, or null when it can, for the menu to hide the row and the viewer to disable its
 * button with the words (ui-controls). It reads the one selected frame's model (`frames.get`, cached) against `models.list`, and
 * whether a refine of the frame is already under way. With several frames the row is hidden anyway, so this answers null; while the
 * model is unknown it answers `unsupported`, so the row never shows and then disappears. A frame a procedure made (cut-out, 2048) has no image-to-image request of its own to
 * detail from, so it answers `unsupported`. A picture from outside has no model: it passes only when the caller gives `panelModel`, the
 * parameters panel's model, and that model can, and, when `panelPrompt` is given, the panel's prompt is not empty (the refine takes it
 * from there); the gallery and the preview both pass them. Call it in `setup`.
 */
export function useDetailBlock(
  selected: MaybeRefOrGetter<readonly FrameId[]>,
  panelModel?: MaybeRefOrGetter<string | null | undefined>,
  panelPrompt?: MaybeRefOrGetter<string | undefined>,
) {
  const { orpc } = useStudioApi();
  const { isPending } = useRefining();
  const { only, frame } = useOnlyFrame(selected);
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  return computed<DetailBlock | null>(() => {
    if (only.value === null) {
      return null;
    }
    const open = frame.data.value;
    if (open?.id !== only.value) {
      return 'unsupported';
    }
    const wanted = isGeneratedFrame(open) ? open.model : toValue(panelModel);
    return blockOf(
      open,
      models.data.value?.find((model) => model.id === wanted),
      (toValue(panelPrompt)?.trim() ?? 'filled') === '',
      isPending(only.value),
    );
  });
}

/** Whether «Деталізувати» can work on the selection (`useDetailBlock` finds nothing in its way). Call it in `setup`. */
export function useDetailSupport(
  selected: MaybeRefOrGetter<readonly FrameId[]>,
  panelModel?: MaybeRefOrGetter<string | null | undefined>,
  panelPrompt?: MaybeRefOrGetter<string | undefined>,
) {
  const block = useDetailBlock(selected, panelModel, panelPrompt);
  return computed(() => block.value === null);
}
