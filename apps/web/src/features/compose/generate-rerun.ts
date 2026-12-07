import { actOutcome } from './generate-act.ts';
import { otherModelFrame, rerunFrames } from './rerun.ts';

import type { SubmitPart } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { useDraftStore } from './draft-store.ts';
import type { Sender, useEngineMissing } from './generate-send.ts';
import type { FrameId, ModelId } from '@onart/contracts';

/**
 * «Згенерувати ще раз» for the frames `ids` (`rerunFrames`): as many new frames of each as the panel's count says, the panel's seed
 * field untouched. The frames sent before a refusal are one row of the history, however many were selected; a refusal after some
 * went is `partial`, as a matrix's, and `progress` says how far it got.
 */
export function useRerun(
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  sender: Sender,
  engine: ReturnType<typeof useEngineMissing>,
) {
  return async (ids: readonly FrameId[]) => {
    const parts: SubmitPart[] = [];
    const sendKept = engine.unless((request) => sender.send(request, false, parts));
    const outcome = await rerunFrames(client, ids, sendKept, draft.count);
    sender.record('rerun', parts);
    sender.progress.value = { sent: parts.length, total: ids.length };
    return actOutcome(parts.length, outcome);
  };
}

/**
 * «Той самий кадр на іншій моделі» for frame `id` (`otherModelFrame`): one generation of its request on `model`, the panel's draft and seed
 * field untouched. What it sent is one row of the history, as a rerun's.
 */
export function useOtherModel(
  client: StudioClient,
  sender: Sender,
  engine: ReturnType<typeof useEngineMissing>,
) {
  return async (id: FrameId, model: ModelId) => {
    const parts: SubmitPart[] = [];
    const sendKept = engine.unless((request) => sender.send(request, false, parts));
    const outcome = await otherModelFrame(client, id, model, sendKept);
    sender.record('rerun', parts);
    return actOutcome(parts.length, outcome);
  };
}
