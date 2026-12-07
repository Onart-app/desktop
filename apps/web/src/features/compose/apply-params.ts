import { knobsRefusedBy } from '@onart/contracts';

import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { markSession, markSessionMask } from './draft-logic.ts';
import { draftFlips, quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { errorToast } from './error-text.ts';
import { appliedText, paramsOfFrame, snapshotParams } from './frame-params.ts';
import { noParamsText, requestSourceOf } from './frame-request.ts';
import { w } from '../../shared/i18n/index.ts';

import type { Composer } from './composer.ts';
import type { DraftParams } from './frame-params.ts';
import type { FrameId, ModelInfo, StoredGenerationRequest } from '@onart/contracts';

/** What a frame's parameters make of the draft, and the words of the toast that tells it. */
export interface FrameParamsValues {
  /** The values to put into the draft, the session's marks on its pictures included. */
  values: Partial<DraftParams>;
  /** The frame's model, when it is among the studio's. */
  info: ModelInfo | undefined;
  modelFound: boolean;
  request: StoredGenerationRequest;
  /** A knob of the frame the model no longer takes was left out. */
  bent: boolean;
}

/**
 * «Застосувати параметри»: `paramsFromFrame` puts the frame's generation parameters into the draft. `composer`
 * is the panel's.
 */
export function useApplyParams(composer: Composer) {
  const { client } = useStudioApi();
  const draft = useDraftStore();
  const anonymous = useScopeAnonymous();

  /**
   * The draft values the frame's parameters make (a frame a procedure made takes the parameters of the generated frame it comes from);
   * undefined when the frame has none to take (imported, or its chain broke), and null while the model list is not in.
   * Nothing is written: `paramsFromFrame` and the agent's `window fill --from` both put the values in their own act.
   * @throws the studio's refusal when the frame cannot be read.
   */
  async function frameParamsOf(id: FrameId): Promise<FrameParamsValues | undefined | null> {
    const models = composer.models.value;
    if (models === undefined) {
      return null;
    }
    const source = await requestSourceOf(client, await client.frames.get({ id }));
    if (source === undefined) {
      return undefined;
    }
    const info = models.find((model) => model.id === source.frame.model);
    const { values, modelFound } = paramsOfFrame(source.frame, source.request, info, {
      aspect: draft.aspect,
    });
    // a frame of the session names the session's pictures (or the ones sealed into it)
    const marked: Partial<DraftParams> =
      values.refs === undefined
        ? values
        : {
            ...values,
            refs: markSession(values.refs, anonymous.value),
            ...(values.mask === undefined || values.mask === null
              ? {}
              : { mask: markSessionMask(values.mask, anonymous.value) }),
          };
    return {
      values: marked,
      info,
      modelFound,
      request: source.request,
      bent: info !== undefined && knobsRefusedBy(info, source.frame.params).length > 0,
    };
  }

  /**
   * «Застосувати параметри»: every generation parameter of the frame goes into the panel and nothing starts; «Скасувати»
   * puts back what those fields held. A frame with none to take (imported, or its chain broken) is told in a toast (only a drop or a
   * broken chain can bring one here: its row and buttons are hidden).
   */
  async function paramsFromFrame(id: FrameId): Promise<void> {
    try {
      const taken = await frameParamsOf(id);
      if (taken === null) {
        showToast({ text: w().web.features.compose.paramsListNotReady });
        return;
      }
      if (taken === undefined) {
        showToast({ text: noParamsText() });
        return;
      }
      const keys = Object.keys(taken.values) as (keyof DraftParams)[];
      const before = snapshotParams(draft, keys);
      quiet(() => {
        draft.assign(taken.values);
      });
      // the panel's burst row takes no second row for this act: its flips write under `quiet` too
      showToast({
        text:
          taken.modelFound && taken.info !== undefined
            ? appliedText(taken.bent)
            : w().web.features.compose.frameModelGone,
        mark: 'params' as const,
        ...draftFlips(draft, keys, before),
      });
    } catch (error) {
      showToast(errorToast(error, w().web.features.compose.paramsNotRead));
    }
  }

  return { paramsFromFrame, frameParamsOf };
}
