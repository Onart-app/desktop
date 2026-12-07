import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { vi } from 'vitest';
import { nextTick } from 'vue';

import type { FrameId, WorkspaceId } from '@onart/contracts';
import type { DraftPlace, DraftSeam, SavedPatch } from './draft-persist.ts';

/** The frames and workspaces the draft's tests use. */
export const FRAME = 'frm_000000000a' as FrameId;
export const OTHER = 'frm_000000000b' as FrameId;
export const WS_A = MAIN_WORKSPACE_ID;
export const WS_B = 'wsp_000000000b' as WorkspaceId;
/** The anonymous session's workspace. */
export const WS_S = 'wsp_000000000s' as WorkspaceId;

/** A seam over a map: what the studio holds by workspace, and every write made to it. `fail` makes a read reject. */
export function memorySeam(initial: Partial<Record<WorkspaceId, SavedPatch>> = {}) {
  const held = new Map<WorkspaceId, SavedPatch>(
    Object.entries(initial) as [WorkspaceId, SavedPatch][],
  );
  const writes: { workspaceId: WorkspaceId; draft: SavedPatch; leaving: boolean }[] = [];
  const state = { fail: false };
  const seam: DraftSeam = {
    read: (workspaceId) =>
      state.fail
        ? Promise.reject(new Error('studio unreachable'))
        : Promise.resolve(held.get(workspaceId) ?? null),
    write: (workspaceId, draft, leaving) => {
      writes.push({ workspaceId, draft, leaving });
      held.set(workspaceId, draft);
      return Promise.resolve();
    },
  };
  return { seam, held, writes, state };
}

/** Lets the reads that are out come back, and the timers of the writes run. */
export const settle = async (ms = 1000): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
  await nextTick();
};

/** The place the panel shows: `id`'s workspace (the anonymous session when `session`), or none while it is not known. */
export const placeOf = (id: WorkspaceId | null, session = false): DraftPlace | null =>
  id === null ? null : { id, session };
