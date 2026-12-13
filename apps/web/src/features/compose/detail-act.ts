import {
  carriedBy,
  DETAIL_AREA_PROMPTS_MAX,
  detailAreasModeOf,
  detailAreasRequest,
  isGeneratedFrame,
  modeTakesLoras,
} from '@onart/contracts';

import { detailPicturesOf, leftOutNote, maskHasEdits } from '../../entities/frame/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { assistantFailure } from './area-route.ts';
import { helperBusy } from './error-text.ts';
import {
  beginHelperCall,
  endHelperCall,
  helperCancelled,
  helperCancelledText,
  helperLanguage,
  helperSamplingOf,
} from './helper-task.ts';

import type { DetailAreaPrompt, FrameId, GenerationRequest, ProjectId } from '@onart/contracts';
import type { MaskRef, useFrameStore } from '../../entities/frame/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { AssistantGap } from './assistant-gap.ts';
import type { useDraftStore } from './draft-store.ts';
import type { LoraSetting } from './profiles.ts';

/** A painted mask that holds detail areas, on the frame that is the draft's base: what the assistant describes the areas of. */
export interface DetailOnly {
  frame: FrameId;
  mask: MaskRef;
}

/** The frame and mask whose detail areas the assistant can describe: the draft's base is a frame of the gallery and its mask holds detail areas. Null for every other draft. */
export function detailAreasOf(draft: ReturnType<typeof useDraftStore>): DetailOnly | null {
  const { mask } = draft;
  const first = draft.refs[0];
  return mask?.detail !== undefined && draft.base && first?.kind === 'frame'
    ? { frame: first.id as FrameId, mask }
    : null;
}

/**
 * The detail-only pass the draft stands for: its base is a frame of the gallery and its mask holds detail areas and no remove or edit
 * area. Such a pass asks no instruction (it redraws with the frame's own prompt, model, LoRAs and seed), so it does not go through the
 * panel's own request. Null for every other draft.
 */
export function detailOnlyOf(draft: ReturnType<typeof useDraftStore>): DetailOnly | null {
  const pass = detailAreasOf(draft);
  return pass !== null && pass.mask.remove === undefined && !maskHasEdits(pass.mask) ? pass : null;
}

/** What writing the areas' prompts came to: the entries to send, the press going on without them (the toast said why), or the press stopped. */
export type DetailWriting =
  { kind: 'written'; areas: DetailAreaPrompt[] } | { kind: 'without' } | { kind: 'stopped' };

/** What the assistant writes the areas' prompts for: the pass, the request that will go, and the project whose texts of the assistant apply (none: the session's). */
export interface DetailWriteOf {
  pass: DetailOnly;
  request: GenerationRequest;
  projectId: ProjectId | null;
  /** Why the assistant cannot answer now, when the panel already knows: nothing is sent then, and the toast says the pass goes without. */
  gap: AssistantGap | null;
}

/**
 * The first half of «Змінити» on a detail-only pass: the assistant describes each painted area from its own crop (`prompt.detail`, one
 * task of the GPU queue), shown as the helper's other calls are (✦ lit while it waits and writes, the frame's tile marked). The entries
 * go back as `detail.areas`, by the areas' own bounds; the draft's «Задум», when it has one, goes along as the person's brief. No stop before the send: an absent, blind or failing assistant (the toast says
 * which) sends the pass without prompts, and so does an answer with no text; only a busy assistant or a call the user took off the
 * queue stops the press. The request's model and LoRAs are the ones the areas are redrawn with.
 */
export async function writeDetailPrompts(
  client: StudioClient,
  draft: ReturnType<typeof useDraftStore>,
  frames: ReturnType<typeof useFrameStore>,
  { pass, request, projectId, gap }: DetailWriteOf,
): Promise<DetailWriting> {
  if (gap !== null) {
    // the pass goes on without what it asked for: the bell keeps the line, whatever the cause
    showToast({ text: w().web.features.compose.detailWrite.without(gap.text), failed: true });
    return { kind: 'without' };
  }
  if (draft.helperBusy) {
    showToast({ text: helperBusy() });
    return { kind: 'stopped' };
  }
  // the call belongs to the panel that made it (a switch of workspace meanwhile leaves its marks there)
  const panel = draft.pinned();
  const taskId = beginHelperCall(panel);
  frames.setDescribing(pass.frame);
  const brief = draft.idea.trim();
  try {
    const answer = await client.prompt.detail({
      ...helperLanguage(),
      frameId: pass.frame,
      mask: pass.mask.id,
      ...(brief === '' ? {} : { instruction: brief }),
      taskId,
      ...(projectId === null ? {} : { projectId }),
      model: request.model,
      ...(request.loras === undefined || request.loras.length === 0
        ? {}
        : { loras: request.loras.map(({ name, strength }) => ({ name, strength })) }),
      ...helperSamplingOf(draft),
    });
    const areas = answer.areas
      .filter(({ positive }) => positive.trim() !== '')
      .slice(0, DETAIL_AREA_PROMPTS_MAX)
      .map(({ bounds, positive }) => ({ bounds, prompt: positive.trim() }));
    return areas.length === 0 ? { kind: 'without' } : { kind: 'written', areas };
  } catch (error) {
    if (helperCancelled(error)) {
      showToast({ text: helperCancelledText() });
      return { kind: 'stopped' };
    }
    const said = assistantFailure(error, w().web.features.compose.detailWrite.failed);
    showToast({
      text: w().web.features.compose.detailWrite.without(said.text),
      failed: said.failed,
    });
    return { kind: 'without' };
  } finally {
    endHelperCall(panel);
    frames.setDescribing(null);
  }
}

/** The model the panel shows and the LoRAs it holds: what a detail-only pass is drawn with (none: the frame's own model). */
export interface PanelModel {
  id: string;
  loras: readonly LoraSetting[];
}

/**
 * The request of a detail-only pass (`detailAreasRequest`): the frame's own prompt, style and seed with the painted mask and the strength
 * the panel holds, drawn on the model the panel shows (`panel`; the frame's own while it names none) in the mode that model's start image
 * takes. Another model than the frame's carries the panel's LoRAs, and the frame's negative only where it takes one. Null, after a toast
 * that says why, where the frame is not a generated one or the model takes no start image. The frame's own references and named
 * pictures go along as far as the mode takes them (every area of the pass is redrawn with them); what was left out is said once.
 */
export async function detailOnlyRequest(
  client: StudioClient,
  { frame: id, mask }: DetailOnly,
  panel?: PanelModel,
): Promise<GenerationRequest | null> {
  const [frame, models] = await Promise.all([client.frames.get({ id }), client.models.list()]);
  const info = isGeneratedFrame(frame)
    ? models.find((model) => model.id === (panel?.id ?? frame.model))
    : undefined;
  const { pictures, gone } = await detailPicturesOf(client, frame);
  const mode = detailAreasModeOf(info, false, pictures);
  if (!isGeneratedFrame(frame) || info === undefined || mode === null) {
    showToast({ text: w().common.noDetailMode });
    return null;
  }
  const modeInfo = info.modes.find((one) => one.name === mode);
  const carried = carriedBy(info, mode, pictures);
  const leftOut = leftOutNote(carried, gone);
  if (leftOut !== undefined) {
    showToast({ text: leftOut });
  }
  return detailAreasRequest(
    frame,
    mode,
    {
      mask: mask.id,
      ...(mask.detail?.strength === undefined ? {} : { strength: mask.detail.strength }),
      carried,
    },
    panel === undefined || info.id === frame.model
      ? undefined
      : {
          model: info.id,
          negative: info.supports.negative,
          loras: modeTakesLoras(info, modeInfo) ? panel.loras : [],
        },
  );
}
