import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { projectName } from '../../shared/lib/index.ts';

import {
  noteRevivedName,
  projectDeletedKeys,
  useCreateProject,
} from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { RESTORE_NEW, RESTORE_ORIGIN, RESTORE_REVIVE, restoreProject } from './place-request.ts';
import { useMoveFrames } from './use-move.ts';

import type { PlaceRequest } from './place-request.ts';
import type { FrameId, ProjectId, WorkspaceId } from '@onart/contracts';

/** What the acts of the dialog ask of its owner (the gallery, the viewer or the projects panel). */
export interface PlaceActs {
  /** Brings trashed frames back (`useSelectionActions().restore`): to their own project, or all into `projectId`. */
  restore: (ids: readonly FrameId[], projectId?: ProjectId) => Promise<void>;
  /** The project a frame on screen is in (a move's undo needs it). */
  projectOf: (id: FrameId) => ProjectId | undefined;
  /** A move or a keep went through: the owner drops its selection (or steps to the next frame). */
  moved?: () => void;
  /** A restore was confirmed, before it runs: the viewer steps to the next frame at once. */
  restoring?: () => void;
}

/**
 * What the dialog's primary button does: `run(asked, chosen, into)` brings the frames back or moves them into the
 * project `chosen` names; «Нова колекція» makes it first in the workspace `into` (`useCreateProject`), and a refusal does nothing but
 * say so. A restore calls `restore` once, with a `projectId` only when the choice differs from where the frames came from
 * (`restoreProject`); «Відновити колекцію «X»» (`RESTORE_REVIVE`) first brings the project back from the trash (`projects.undelete`),
 * then each frame goes to it, and «На свої місця» does the same for every source project in the trash, each frame going to its own (a project the studio refuses leaves its frames in the trash and a toast names it, the others go on); a move is `useMoveFrames` (its toast says where the frames went), and one that went through lets the owner
 * drop its selection. Call it in `setup`.
 */
export function usePlaceActs(options: PlaceActs) {
  const create = useCreateProject();
  const move = useMoveFrames();
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();

  /**
   * Brings the projects of the request that sit in the trash back whole, one at a time: a project the studio refuses (it is no longer in
   * the trash) does not stop the others, and a toast names it. Answers the frames that must stay in the trash because their project did
   * not come back; null when the request has no project to bring back.
   */
  async function revive(asked: PlaceRequest): Promise<ReadonlySet<FrameId> | null> {
    if (asked.revives.length === 0) {
      return null;
    }
    const stay = new Set<FrameId>();
    const refused: string[] = [];
    for (const one of asked.revives) {
      try {
        noteRevivedName(one.name, await client.projects.undelete({ id: one.id }));
      } catch {
        refused.push(`«${projectName(one)}»`);
        one.frames.forEach((id) => stay.add(id));
      }
    }
    if (refused.length < asked.revives.length) {
      await Promise.all(
        projectDeletedKeys(orpc).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    }
    if (refused.length > 0) {
      showToast({
        text: w().web.features.frameActions.notRevived(refused.join(', ')),
        failed: true,
      });
    }
    return stay;
  }

  /** Moves the frames into `projectId`. */
  async function moveInto(asked: PlaceRequest, projectId: ProjectId): Promise<void> {
    const done = await move(
      asked.ids.map((id) => ({ id, from: options.projectOf(id) })),
      projectId,
    );
    if (done) {
      options.moved?.();
    }
  }

  /** Brings the frames back, into `projectId` or — without one — each to its own project. */
  async function restoreInto(asked: PlaceRequest, projectId?: ProjectId): Promise<void> {
    options.restoring?.();
    await (projectId === undefined
      ? options.restore(asked.ids)
      : options.restore(asked.ids, projectId));
  }

  return async (asked: PlaceRequest, chosen: string, into?: WorkspaceId): Promise<void> => {
    if (chosen === RESTORE_REVIVE || (chosen === RESTORE_ORIGIN && asked.revives.length > 0)) {
      const stay = await revive(asked);
      const ids = stay === null ? [] : asked.ids.filter((id) => !stay.has(id));
      if (ids.length > 0) {
        await restoreInto({ ...asked, ids });
      }
    } else if (chosen === RESTORE_NEW) {
      const made = await create(into);
      if (made === null) {
        showToast({ text: w().web.features.frameActions.notCreated, failed: true });
        return;
      }
      await (asked.kind === 'restore' ? restoreInto(asked, made.id) : moveInto(asked, made.id));
    } else if (asked.kind === 'restore') {
      await restoreInto(asked, restoreProject(asked, chosen));
    } else {
      await moveInto(asked, chosen as ProjectId);
    }
  };
}
