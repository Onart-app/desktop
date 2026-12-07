import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { applyFrameChanges, framesDetail } from '../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  ActRefused,
  chunks,
  conflictLine,
  errorReason,
  framesWord,
  refusalToast,
  swapFlips,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useWhereabouts } from './frame-where.ts';
import { useOpenInProject } from './use-open-in-project.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Frame, FrameId, ProjectId } from '@onart/contracts';

/** Each frame with the project it is in (or, for a move, goes to). */
type Placed = readonly (readonly [FrameId, ProjectId])[];

/** A frame to move and the project it is in now (the undo needs it). */
export interface MoveItem {
  readonly id: FrameId;
  /** The project the frame is in now; absent when the caller does not know (then the move cannot be undone for it). */
  readonly from: ProjectId | undefined;
}

/** What the user reads when a move was refused for a reason he can act on, or null. */
function refusalWords(error: unknown): string | null {
  return conflictLine(errorReason(error)) ?? null;
}

/** Runs a flip's move: a refusal the user can act on goes to the history in his words, any other failure as it came. */
async function moveFlip(move: () => Promise<void>): Promise<void> {
  try {
    await move();
  } catch (error) {
    const words = refusalWords(error);
    if (words !== null) {
      throw new ActRefused(words);
    }
    throw error;
  }
}

/** `frames.move` of `ids` in calls of the most the studio takes (the contract caps a call); answers the frames that changed. */
async function moveInCalls(
  client: StudioClient,
  ids: readonly FrameId[],
  projectId: ProjectId,
): Promise<Frame[]> {
  const changed: Frame[] = [];
  for (const part of chunks(ids)) {
    changed.push(...(await client.frames.move({ ids: part, projectId })).items);
  }
  return changed;
}

/**
 * Moves frames to another project: `frames.move`, then the lists, the counts and the groups follow
 * (`applyFrameChanges`, and the server's `frame.updated` / `turn.created` refetch the rest). A toast says where they
 * went — the workspace too when it is not the one on screen (`useWhereabouts`) — and offers «Скасувати», which moves each frame back to the project it left (so the original group takes it
 * again, in its workspace). A frame already in the target is skipped by the server and not counted. A refusal is a toast with its reason
 * («Кадр зараз у роботі»: a queued or running job reads the frame). Call it in `setup`; it answers whether anything moved.
 */
export function useMoveFrames(): (
  items: readonly MoveItem[],
  target: ProjectId,
) => Promise<boolean> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const whereabouts = useWhereabouts();
  // in the anonymous session a move is a keep: nothing enters the session, so there is no undo
  const anonymous = useScopeAnonymous();
  const openInProject = useOpenInProject();

  /** Puts each frame in the project it is paired with, one call per project; the lists follow (`applyFrameChanges`), the rest follows the `frame.updated` event. */
  async function put(placed: Placed): Promise<void> {
    const groups = new Map<ProjectId, FrameId[]>();
    for (const [id, projectId] of placed) {
      groups.set(projectId, [...(groups.get(projectId) ?? []), id]);
    }
    await moveFlip(async () => {
      for (const [projectId, ids] of groups) {
        applyFrameChanges(queryClient, orpc, await moveInCalls(client, ids, projectId));
      }
    });
  }

  /** The project each frame is in now, read from the studio. */
  function read(ids: readonly FrameId[]): Promise<Placed> {
    return Promise.all(
      ids.map(async (id) => [id, (await client.frames.get({ id })).projectId] as const),
    );
  }

  /** The row of a move: its undo swaps (it reads where the frames are, puts them where they left, and its redo puts them where it read). */
  function record(moved: readonly MoveItem[], text: string, detail: string | undefined): void {
    const left = moved.flatMap(({ id, from }) => (from === undefined ? [] : [[id, from] as const]));
    const ids = left.map(([id]) => id);
    const [first] = ids;
    if (first === undefined) {
      showToast({ text });
      return;
    }
    showToast({
      text,
      detail,
      frames: ids,
      beside: { label: w().common.show, run: () => void openInProject(first) },
      ...swapFlips<Placed>(left, { read: () => read(ids), write: put }),
    });
  }

  return async (items, target) => {
    if (items.length === 0) {
      return false;
    }
    // read before the call: its answer takes the frames out of the lists they stood in
    const ids = items.map((item) => item.id);
    const detail = framesDetail(queryClient, orpc, ids);
    try {
      applyFrameChanges(queryClient, orpc, await moveInCalls(client, ids, target));
      const moved = items.filter((item) => item.from !== target);
      if (moved.length > 0) {
        const where = whereabouts(target);
        if (anonymous.value) {
          showToast({ text: w().web.features.frameActions.savedIn(where.name) });
        } else {
          record(
            moved,
            w().web.features.frameActions.moved(framesWord(moved.length), where.words),
            detail,
          );
        }
      }
      return moved.length > 0;
    } catch (error) {
      showToast(refusalToast(refusalWords(error), w().web.features.frameActions.moveFailed));
      return false;
    }
  };
}
