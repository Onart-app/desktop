import { computed, ref } from 'vue';

import { useScopeAnonymous, useScopeWorkspace } from '../../entities/project/index.ts';
import { sharedSource } from './place-request.ts';
import { useMoveFrames } from './use-move.ts';

import type { FrameId, ProjectId } from '@onart/contracts';
import type { PressPoint } from '../../shared/lib/index.ts';
import type { PlaceDialog } from './use-place-dialog.ts';

/** What the picker asks of its owner. */
export interface MovePickOptions {
  /** The project a frame on screen is in (a move's undo needs it, and a project all frames are in is not offered). */
  projectOf: (id: FrameId) => ProjectId | undefined;
  /** A move went through: the owner drops its selection (or steps to the next frame). */
  moved?: () => void;
}

/** Where the picker hangs from when the key opened it: high and central, where the eye is. */
function keyPoint(): PressPoint {
  return { x: window.innerWidth / 2, y: window.innerHeight / 4 };
}

/**
 * M and «Перемістити…»: frames go into a project of the workspace on screen picked from `c-project-pick` (typed letters, the last
 * used on top), at once, with the move's «Скасувати» toast (`useMoveFrames`). Its last row opens the one dialog where frames go
 * (`dialog`: another workspace, a new project); the anonymous session, which keeps frames instead of moving them, and a view with no
 * workspace go straight to the dialog. `c-move-pick` draws it. Call it in `setup`.
 */
export function useMovePick(dialog: PlaceDialog, options: MovePickOptions) {
  const move = useMoveFrames();
  const anonymous = useScopeAnonymous();
  const workspaceId = useScopeWorkspace();

  const open = ref(false);
  const anchor = ref<PressPoint | null>(null);
  const ids = ref<readonly FrameId[]>([]);
  /** The project every asked frame is in, which the picker leaves out. */
  const hide = computed(() => sharedSource(ids.value.map(options.projectOf)));

  /** Asks where `asked` go; `at` is where the picker hangs from (the viewport's upper middle without it). */
  function ask(asked: readonly FrameId[], at?: PressPoint): void {
    if (asked.length === 0) {
      return;
    }
    if (anonymous.value || workspaceId.value === null) {
      dialog.askMove(asked);
      return;
    }
    ids.value = asked;
    anchor.value = at ?? keyPoint();
    open.value = true;
  }

  /** The picker's choice: the frames go into `projectId`. */
  async function pick(projectId: ProjectId): Promise<void> {
    const done = await move(
      ids.value.map((id) => ({ id, from: options.projectOf(id) })),
      projectId,
    );
    if (done) {
      options.moved?.();
    }
  }

  /** The footer row: the dialog opens for the same frames. */
  function more(): void {
    dialog.askMove(ids.value);
  }

  /** The menu asks to close (Esc, a press away, a pick). */
  function setOpen(value: boolean): void {
    open.value = value;
  }

  return { open, anchor, hide, workspaceId, ask, pick, more, setOpen };
}

/** What `useMovePick` hands its owner. */
export type MovePick = ReturnType<typeof useMovePick>;
