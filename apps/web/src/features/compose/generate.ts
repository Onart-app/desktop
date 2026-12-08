import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { useAssistantGap } from './assistant-gap.ts';
import { useDraftStore } from './draft-store.ts';
import { estimateSeconds, renderRate } from './estimate.ts';
import { useFramePreview } from './frame-preview.ts';
import { useAct } from './generate-act.ts';
import { useOtherModel, useRerun } from './generate-rerun.ts';
import { useEngineMissing, useSend } from './generate-send.ts';
import { actSize } from './matrix.ts';
import { currentSize } from './size.ts';

import type { Composer } from './composer.ts';
import type { Size } from './size.ts';
import { isGeneratedFrame } from '@onart/contracts';

/** How many recent frames the estimate looks at. */
const TIMING_FRAMES = 24;

/**
 * What «Згенерувати» says besides its name: the frames in all (a `{a|b}` matrix times the count) and, once frames of the model have run, the time
 * (`estimate.ts` learns it from the studio's recent frames; any cfg but 1 doubles it).
 */
function useEta(composer: Composer) {
  const { orpc } = useStudioApi();
  const draft = useDraftStore();
  const preview = useFramePreview(composer);
  const recent = useQuery(orpc.frames.list.queryOptions({ input: { limit: TIMING_FRAMES } }));
  return computed(() => {
    const { info, choice } = composer;
    const rate =
      info.value === undefined
        ? null
        : renderRate((recent.data.value?.items ?? []).filter(isGeneratedFrame), info.value.id);
    const limits = info.value?.limits;
    const longSide = choice.value?.base.longSide;
    const sizeOnScreen = (): { size?: Size } => {
      const size =
        preview.fromRef.value || limits === undefined || longSide === undefined
          ? preview.current.value
          : currentSize(draft.sizeState(), { limits, longSide });
      return size === undefined ? {} : { size };
    };
    const seconds =
      rate === null || longSide === undefined
        ? null
        : estimateSeconds(rate, {
            steps: draft.steps,
            cfg: draft.cfg,
            longSide,
            // the size on screen (the explicit one, or the tile at the «Розмір»; in an edit the studio's): the area it renders
            ...sizeOnScreen(),
            count: actSize(draft).frames,
          });
    // the frame the press makes, for the price of a frame on another server: the size on screen, else the profile's square
    const { size } = sizeOnScreen();
    const frame: Size | undefined =
      size ?? (longSide === undefined ? undefined : { width: longSide, height: longSide });
    return { count: actSize(draft).frames, seconds, frame };
  });
}

/**
 * «Згенерувати»: the draft becomes a `generate.submit` for the project's thread «main». An
 * empty prompt does nothing but tells the caller (`empty`: shake the button and focus the prompt); no
 * project (the «Обране» view) is `no-project`; a ComfyUI model while no engine is installed sends nothing and is
 * `no-engine` (the caller toasts and offers «Завантажити рушій», which opens the first run's engine step); one that refuses at once for the engine (`ENGINE_UNAVAILABLE`) is `no-engine`, or `engine-installing` while an install has it out of use; a studio that refuses because a chosen model file is not on disk (
 * `CONFLICT` `model-files`) is `model-files`, and `missing` names the variants («INT4») for the caller's toast, which opens «Моделі зображень». After a send, a random seed field shows the seed the
 * studio drew (read from the first job), so a good one can be locked with one click; the gallery's pending tiles
 * are the answer (on a phone the panel switches to the gallery for them). `ready`
 * says whether there is a project to send to (`composer` is the panel's, from `provideComposer`); `eta` is the count, once frames have run the time, and the frame's size (what a frame on another server is priced by). `rerun` and `otherModel` send a frame's own request (again, or on another model) and leave the draft as it is.
 */
export function useGenerate(composer: Composer) {
  const { client } = useStudioApi();
  const draft = useDraftStore();
  const sender = useSend(client, draft);
  const engine = useEngineMissing(composer);
  const gap = useAssistantGap();
  const act = useAct(composer, draft, sender, { engine, assistant: () => gap.value });

  return {
    ready: act.ready,
    borrowed: act.borrowed,
    busy: sender.busy,
    question: act.question,
    missing: sender.missing,
    local: sender.local,
    progress: sender.progress,
    eta: useEta(composer),
    generate: act.generate,
    rerun: useRerun(client, draft, sender, engine),
    otherModel: useOtherModel(client, sender, engine),
  };
}
