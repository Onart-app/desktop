import { ActEnded, DEAD_REASONS, errorReason } from '../../shared/lib/index.ts';
import { projectDeletedKeys } from './deleted-keys.ts';

import type { StudioClient, StudioQueries } from '../../shared/api/index.ts';
import type { ActFlip } from '../../shared/lib/index.ts';
import type { Project, ProjectAddInput } from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';

/**
 * The two sides of an added project's row. A project's delete is final (core deletes its files for good), so the undo asks
 * the studio to delete it only while it holds nothing (`ifEmpty`: no frame, active or in the trash, no reference, no saved text); once anything is in it
 * the row is over. The redo adds it again from the same input (a new id), and the next undo meets that one.
 */
export function projectAddFlips(
  deps: { client: StudioClient; orpc: StudioQueries; queryClient: QueryClient },
  made: Project,
  input: ProjectAddInput,
): { undo: ActFlip; redo: ActFlip } {
  const { client, orpc, queryClient } = deps;
  let id = made.id;
  return {
    undo: async () => {
      try {
        await client.projects.delete({ id, ifEmpty: true });
      } catch (error) {
        if (errorReason(error) === 'not-empty') {
          throw new ActEnded(DEAD_REASONS.notEmpty);
        }
        throw error;
      }
      await Promise.all(
        projectDeletedKeys(orpc).map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
    redo: async () => {
      id = (await client.projects.add(input)).id;
      await queryClient.invalidateQueries({ queryKey: orpc.projects.key() });
    },
  };
}
