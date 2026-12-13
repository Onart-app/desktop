import { w } from '../../shared/i18n/index.ts';
import { isGeneratedFrame } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import {
  detailPicturesOf,
  detailRequest,
  isProcedureMode,
  leftOutNote,
  refineModeOf,
  refinePlanOf,
  refineProfileOf,
  refineRequestOf,
  submitNoteText,
  uploadWholeMask,
} from '../../entities/frame/index.ts';
import { useEngineMissingFor } from '../../entities/environment/index.ts';
import { offerWaiting } from '../../entities/memory/index.ts';
import { missingModelFiles, useMissingFilesToast } from '../../entities/model-files/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast, toastEngineMissing } from '../../shared/ui/index.ts';
import { isEngineMissingRefusal } from './frame-refusal.ts';
import { useRefining } from './refine-pending.ts';
import { useRecordWork } from './use-procedure.ts';
import { DETAIL_WORDS } from './use-detail-support.ts';

import type {
  Carried,
  Frame,
  FrameId,
  FramePictures,
  GenerationRequest,
  ImageRef,
  ModelInfo,
} from '@onart/contracts';

/** What «Деталізувати» did: queued a job, found the frame already made (cache hit), or told why not. */
type RefineOutcome =
  { kind: 'queued' } | { kind: 'existing'; id: FrameId } | { kind: 'pending' } | { kind: 'failed' };

/** What the parameters panel holds that «Деталізувати» of a picture from outside takes: the chosen model (null: none yet), the prompt field and the style chip. */
interface PanelSource {
  modelId: string | null;
  prompt: string;
  style?: string;
}

/**
 * What a refine sends: the model it runs on, how to make its request (`whole` says it needs the mask the size of the frame, which
 * the caller uploads and gives to `request`) and what it carries of the frame's pictures (nothing, for a picture from outside).
 */
interface Built {
  model: string;
  whole: boolean;
  request: (mask?: ImageRef) => GenerationRequest;
  carried: Carried;
}

/**
 * The request «Деталізувати» sends for `frame`, or null after a toast says why not. A generated frame refines with its own model and prompt,
 * and carries `pictures`, its own references, as far as the mode takes them;
 * a picture the user brought (not a procedure's child, whose cut-out would lose its transparency) takes the model and the prompt
 * from `panel`: an empty field is told, never filled by a helper. Without `panel` such a picture is not refined.
 */
function requestOf(
  frame: Frame,
  models: readonly ModelInfo[],
  panel: PanelSource | undefined,
  pictures: FramePictures,
): Built | null {
  if (isProcedureMode(frame.mode)) {
    // a frame a procedure made (its cut-out would lose its transparency) is not refined: its row is hidden, this guards the key path
    return null;
  }
  if (isGeneratedFrame(frame)) {
    const model = models.find((one) => one.id === frame.model);
    if (model === undefined) {
      showToast({ text: w().web.features.frameActions.modelGone });
      return null;
    }
    const plan = refinePlanOf(model, pictures);
    if (plan === null) {
      return refused();
    }
    return {
      model: frame.model,
      whole: plan.whole !== undefined,
      request: (mask) => refineRequestOf(frame, plan, refineProfileOf(model), mask),
      carried: plan.carried,
    };
  }
  if (panel === undefined) {
    return null;
  }
  const prompt = panel.prompt.trim();
  if (prompt === '') {
    showToast({ text: DETAIL_WORDS['no-prompt'] });
    return null;
  }
  const panelModel = models.find((one) => one.id === panel.modelId);
  const mode = refineModeOf(panelModel);
  const style = panel.style?.trim() ?? '';
  const own = panel.modelId;
  return own === null || mode === null
    ? refused()
    : {
        model: own,
        whole: false,
        request: () =>
          detailRequest(
            frame,
            { model: own, prompt, ...(style === '' ? {} : { style }) },
            mode,
            refineProfileOf(panelModel),
          ),
        carried: { left: 0 },
      };
}

/** The toast of a model that cannot refine; null, so a caller returns it. */
function refused(): null {
  showToast({ text: w().web.features.frameActions.cannotRefine });
  return null;
}

/**
 * «Деталізувати» for the gallery and the preview: img2img from the frame at the detail profile, queued as a
 * job whose tile appears in the gallery. The returned function answers what happened
 * (`RefineOutcome`): a queued job, the id of a frame that existed already (a cache hit, so the
 * caller can show it), or a failure. A frame whose refine still waits or runs answers `pending` with a toast instead of
 * queuing the same job again (D sends fixed seeds, so a second one would make the same frame). A model that cannot refine and a failure are a short toast, the
 * same wherever the action is asked. A picture from outside is refined only when the caller passes `panel`, the parameters panel's model and
 * prompt (`PanelSource`; the panel owns them, a feature cannot reach the composer): an empty field is a toast, and nothing is loaded for it.
 * A generated frame's own references and named pictures go along as far as the mode takes them; what was left out is said once in a toast.
 * Call it in `setup`.
 */
export function useRefine() {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const record = useRecordWork();
  const toastMissing = useMissingFilesToast();
  const engineMissing = useEngineMissingFor();
  const { state, isPending } = useRefining();

  /** What a failed refine says: the files a chosen model lacks, named as the panel's «Згенерувати» names them and with their download, else the plain line. */
  async function toastRefusal(error: unknown): Promise<void> {
    const missing = missingModelFiles(error);
    if (isEngineMissingRefusal(error)) {
      toastEngineMissing();
    } else if (missing === null) {
      showToast({ text: w().web.features.frameActions.refineFailed, failed: true });
    } else {
      await toastMissing(missing);
    }
  }

  return async (id: FrameId, panel?: PanelSource): Promise<RefineOutcome> => {
    if (isPending(id)) {
      showToast({ text: DETAIL_WORDS.pending });
      return { kind: 'pending' };
    }
    state.inFlight.add(id);
    try {
      const frame = await queryClient.query(orpc.frames.get.queryOptions({ input: { id } }));
      const models = await queryClient.query(orpc.models.list.queryOptions());
      const { pictures, gone } = await detailPicturesOf(client, frame);
      const built = requestOf(frame, models, panel, pictures);
      if (built === null) {
        return { kind: 'failed' };
      }
      const { carried } = built;
      // nothing to run it on: the studio would queue it on a stand-in and the job would fail on its tile
      if (await engineMissing(() => built.model)) {
        toastEngineMissing();
        return { kind: 'failed' };
      }
      const request = built.request(built.whole ? await uploadWholeMask(client, frame) : undefined);
      const result = await client.generate.submit(request);
      offerWaiting(result.waitingFor, client);
      const note = submitNoteText(result);
      if (note !== undefined) {
        showToast({ text: note });
      }
      const leftOut = leftOutNote(carried, gone);
      if (leftOut !== undefined) {
        showToast({ text: leftOut });
      }
      record('refine', [{ kind: 'generate', request, result }]);
      state.jobs.set(id, result.jobIds);
      const existing = result.cached[0]?.frameId;
      return existing === undefined ? { kind: 'queued' } : { kind: 'existing', id: existing };
    } catch (error) {
      await toastRefusal(error);
      return { kind: 'failed' };
    } finally {
      state.inFlight.delete(id);
    }
  };
}
