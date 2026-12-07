import { useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useScopeAnonymous } from '../../entities/project/index.ts';
import {
  DETAIL_WORDS,
  procedureRefusalWords,
  useDetailBlock,
  useRunProcedure,
} from '../../features/frame-actions/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { copyText } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { saveFrameAs } from './save-frame.ts';

import type { Frame, FrameId, PostProcessKind, UpscaleSize } from '@onart/contracts';
import { isGeneratedFrame } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/** What the actions tell the widget: the frame a job asked for already existed. A job that was queued tells nothing: the viewer stays open and the history row shows its work. */
export interface FrameActionHooks {
  /** The job was answered from the cache: this frame already exists, show it. */
  existing: (id: FrameId) => void;
}

/** What a failed procedure says, by kind. */
const processFailed = (kind: PostProcessKind): string => {
  const done = w().web.widgets.cPreview.done;
  return {
    'upscale-2048': done.upscaleFailed,
    upscale: done.upscaleFailed,
    cutout: done.cutoutFailed,
    restore: done.restoreFailed,
    whiten: done.whitenFailed,
  }[kind];
};

/**
 * Runs `work`; a failure is told in a few words (the toast) and logged. The studio's typed refusal of an act that cannot act (no model of its kind,
 * nothing to whiten) is a plain refusal in its own words: it answers the press and is no failure.
 */
async function guarded(failure: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    const refusal = procedureRefusalWords(error);
    if (refusal !== null) {
      showToast({ text: refusal });
      return;
    }
    console.error(failure, error);
    showToast({ text: failure, failed: true });
  }
}

/** What the model list says about a frame's model (absent for an imported picture, which has none, and while the list loads). */
export function useFrameModel(frame: MaybeRefOrGetter<Frame | undefined>) {
  const { orpc } = useStudioApi();
  const models = useQuery(orpc.models.list.queryOptions({ staleTime: Infinity }));
  return computed(() => {
    const open = toValue(frame);
    return open !== undefined && isGeneratedFrame(open)
      ? models.data.value?.find((model) => model.id === open.model)
      : undefined;
  });
}

/**
 * What the model list says about the open frame's model: its info, and what keeps «Деталізувати» from working on it (the gallery's
 * `useDetailBlock`, so the button and the menu never disagree; a picture from outside takes `panelModel` and `panelPrompt`, the
 * parameters panel's): `canRefine` and the words of the refusal, or null.
 */
function useRefineSupport(
  frame: MaybeRefOrGetter<Frame | undefined>,
  panelModel: MaybeRefOrGetter<string | null | undefined>,
  panelPrompt: MaybeRefOrGetter<string | undefined> | undefined,
) {
  const modelInfo = useFrameModel(frame);
  const block = useDetailBlock(
    () => {
      const open = toValue(frame);
      return open === undefined ? [] : [open.id];
    },
    panelModel,
    panelPrompt,
  );
  const canRefine = computed(() => block.value === null);
  const refineReason = computed(() => (block.value === null ? null : DETAIL_WORDS[block.value]));
  return { modelInfo, canRefine, refineReason };
}

/**
 * The preview's actions on one frame, each a call of the studio API with a toast on
 * failure: reveal in Explorer, «Збільшити до 2048» and «Збільшити…» (a size from its menu), «Вирізати фон» and «Вибілити фон» (`postprocess.run`), «Зберегти як…» and copying a value.
 * A job is feedback enough through the history row of the open card (the viewer stays open); a cache hit opens the frame it found. «Деталізувати»
 * is not here: the viewer runs it through the gallery's `useSelectionActions`, one rule for a generated frame and a picture from outside.
 * `canRefine` (only for drawing the button) is false while the model list has not loaded or when the model that would refine the frame
 * (its own, or `panelModel`, the parameters panel's, for a picture from outside) has no image-to-image mode or no detail profile.
 */
export function useFrameActions(
  frame: MaybeRefOrGetter<Frame | undefined>,
  hooks: FrameActionHooks,
  panelModel: MaybeRefOrGetter<string | null | undefined>,
  panelPrompt?: MaybeRefOrGetter<string | undefined>,
) {
  const { client } = useStudioApi();
  const { modelInfo, canRefine, refineReason } = useRefineSupport(frame, panelModel, panelPrompt);
  const anonymous = useScopeAnonymous();

  const runProcedure = useRunProcedure();

  /** Runs `work` on the open frame, if there is one. */
  function onFrame(failure: string, work: (open: Frame) => Promise<void>): Promise<void> {
    const open = toValue(frame);
    return open === undefined ? Promise.resolve() : guarded(failure, () => work(open));
  }

  function answered(result: { cached: { frameId: FrameId }[] }): void {
    const cached = result.cached[0];
    if (cached !== undefined) {
      hooks.existing(cached.frameId);
    }
  }

  return {
    modelInfo,
    canRefine,
    refineReason,
    // the anonymous session has no «Показати в теці»: Explorer would keep thumbnails
    reveal: (): Promise<void> =>
      anonymous.value
        ? Promise.resolve()
        : onFrame(w().web.widgets.cPreview.done.revealFailed, async (open) => {
            await client.frames.reveal({ id: open.id });
            showToast({ text: w().web.widgets.cPreview.done.revealed });
          }),
    process: (kind: PostProcessKind, size?: UpscaleSize): Promise<void> =>
      onFrame(processFailed(kind), async (open) => {
        answered(await runProcedure(open.id, kind, size));
      }),
    save: (): Promise<void> =>
      onFrame(w().web.widgets.cPreview.done.saveFailed, async (open) => {
        if ((await saveFrameAs(open)) === 'saved') {
          showToast({ text: w().web.widgets.cPreview.done.saved });
        }
      }),
    copy: async (what: string, value: string): Promise<void> => {
      showToast({
        text: (await copyText(value))
          ? w().web.widgets.cPreview.copy.done(what)
          : w().web.widgets.cPreview.copy.failed,
      });
    },
  };
}
