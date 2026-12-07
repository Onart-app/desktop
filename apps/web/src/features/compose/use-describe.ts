import { useFrameStore } from '../../entities/frame/index.ts';
import { loadHelperAndRetry } from '../../entities/memory/index.ts';
import { useProjectScope } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { errorCode, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useDraftStore } from './draft-store.ts';
import { helperBusy, unavailableToast } from './error-text.ts';
import {
  beginHelperCall,
  endHelperCall,
  helperCancelledText,
  helperCancelled,
  helperLanguage,
  helperLoras,
  helperNote,
  helperSamplingOf,
  llmFix,
} from './helper-task.ts';
import { w } from '../../shared/i18n/index.ts';

import type { ErrorToast } from './error-text.ts';
import type { FrameId } from '@onart/contracts';

/** The most characters of the model's note a toast shows (the same cut as the prompt helper's). */
const NOTE_MAX = 120;

/** A failed «Промт із зображення» in Ukrainian, by the studio's error code; an unavailable helper that only waits for a press is no failure. */
function describeFailure(error: unknown): ErrorToast {
  switch (errorCode(error)) {
    case 'NOT_FOUND':
      return { text: w().web.features.compose.describe.frameNotFound, failed: true };
    case 'LLM_UNAVAILABLE':
      return unavailableToast(error);
    case 'LLM_NO_VISION':
      return { text: w().web.features.compose.describe.noVision, failed: true };
    case 'LLM_BAD_OUTPUT':
      return { text: w().web.features.compose.describe.badAnswer, failed: true };
    default:
      return { text: w().web.features.compose.describe.failed, failed: true };
  }
}

/** The toast of a description that stands: the model's note (cut), or the plain line, with the flips that swap the prompt back and forth. */
function describedToast(
  rawNote: string | undefined,
  prompts: ReturnType<typeof swapFlips<string>>,
): void {
  const note = rawNote?.trim() ?? '';
  showToast({
    text:
      note === ''
        ? w().web.features.compose.describe.done
        : note.length > NOTE_MAX
          ? `${note.slice(0, NOTE_MAX)}…`
          : note,
    // the model's note may quote the prompt: never a row's label
    label: w().web.features.compose.describe.done,
    mark: 'describe',
    undo: prompts.undo,
    redo: prompts.redo,
  });
}

/**
 * «Промт із зображення»: `describeFrame(id)` has the vision model read the frame's picture back into
 * the prompt that would make it (`prompt.describe`), and the prompt replaces the prompt field. The language model
 * has one job at a time: while it runs `draft.helperBusy` is on (✦ shows busy, and ✦ itself refuses a call) and the
 * frame store's `describing` names the frame, whose tile pulses a badge, so the wait shows when the panel does not
 * (phone, collapsed panel). A call while the model is busy toasts «Асистент зайнятий» and does nothing. The run is
 * a row of the history; the model's note goes
 * to a toast with «Скасувати» too (only while the field still holds the new prompt). If the user edits the prompt
 * meanwhile the answer is dropped, as the prompt helper does. The negative is never touched. The draft's model and LoRAs go
 * along (`helperLoras`), so a described picture made with them again keeps their trigger words. The call is a task of the
 * GPU queue: its id (`draft.helperTaskId`) goes with it, and when the user takes it off the queue the answer
 * is `CANCELLED` — nothing is applied and the toast says «Запит до асистента знято». A failure is a Ukrainian toast; when the
 * studio's own model cannot answer (no model picked, the start failed, no engine) it carries «Асистент», which calls `openLlm` (the
 * caller opens the section; none on a phone). `helperOut` says the memory reading has the helper out of memory (a manual type): the call is not sent and the toast «Асистент не завантажений у памʼять» [У памʼять] loads it and re-sends. Call it in `setup`.
 */
export function useDescribeFrame(openLlm?: () => void, helperOut?: () => boolean) {
  const { client } = useStudioApi();
  const draft = useDraftStore();
  const frames = useFrameStore();
  const scope = useProjectScope();

  async function describeFrame(id: FrameId): Promise<void> {
    if (draft.helperBusy) {
      showToast({ text: helperBusy() });
      return;
    }
    // the memory reading says the helper is out of a manual type's memory: the toast the refusal would carry stands here and
    // nothing is sent (as ✦ «Що виправити» does)
    if (helperOut?.() === true) {
      showToast({
        text: w().web.features.compose.helper.notLoaded,
        action: {
          label: w().common.toMemory,
          run: () => {
            loadHelperAndRetry(client, () => void describeFrame(id));
          },
        },
      });
      return;
    }
    const before = draft.prompt;
    // the call belongs to the panel that made it (a switch of workspace meanwhile leaves its marks and its answer there)
    const panel = draft.pinned();
    const panelId = draft.panelId;
    const taskId = beginHelperCall(panel);
    frames.setDescribing(id);
    try {
      const answer = await client.prompt.describe({
        ...helperLanguage(),
        frameId: id,
        taskId,
        // the panel's project: its workspace's texts of the assistant write the description (the anonymous session's too)
        ...(scope.projectId.value === null ? {} : { projectId: scope.projectId.value }),
        ...helperLoras(draft),
        ...helperSamplingOf(draft),
      });
      if (draft.panelId !== panelId) {
        // the panel is aside: the description goes in quietly if its prompt is still the one before, no toast speaks of another workspace
        if (panel.prompt === before) {
          panel.prompt = answer.positive;
        }
        return;
      }
      if (draft.prompt !== before) {
        showToast({ text: w().web.features.compose.describe.textChanged });
        return;
      }
      draft.prompt = answer.positive;
      // a flip swaps the prompt that stands now for the one before the run: text typed since is kept for the redo
      const prompts = swapFlips(before, {
        read: () => draft.prompt,
        write: (text) => {
          draft.prompt = text;
        },
      });
      describedToast(helperNote(answer), prompts);
    } catch (error) {
      if (draft.panelId !== panelId) {
        return;
      }
      const said = helperCancelled(error)
        ? { text: helperCancelledText(), failed: false }
        : describeFailure(error);
      showToast({
        ...said,
        ...llmFix(error, openLlm, () => {
          loadHelperAndRetry(client, () => void describeFrame(id));
        }),
      });
    } finally {
      endHelperCall(panel);
      frames.setDescribing(null);
    }
  }

  return { describeFrame };
}
