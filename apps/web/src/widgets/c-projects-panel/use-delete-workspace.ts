import { w } from '../../shared/i18n/index.ts';
import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, shallowRef } from 'vue';

import { useProjects } from '../../entities/project/index.ts';
import {
  DEFAULT_DELETE_CHOICE,
  deleteConfirmLabel,
  deleteFailure,
  deleteFate,
  deleteSentence,
  gatheringName,
  isEmptyWorkspace,
  missingFoldersNote,
  normalWorkspaces,
  useWorkspaces,
} from '../../entities/workspace/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { workspaceName } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Ref, ShallowRef } from 'vue';
import type { ProjectId, Workspace, WorkspaceDeleteFate, WorkspaceId } from '@onart/contracts';
import type { DeleteChoice, DeleteRetry } from '../../entities/workspace/index.ts';

/** How a delete ended: the workspace that went, the one to show now, and whether its content moved there (a move) or was deleted (a purge). */
export interface WorkspaceDeleted {
  deleted: WorkspaceId;
  target: WorkspaceId;
  moved: boolean;
}

/** The words of an unread content: the dialog cannot say what it deletes, so it does not delete. */
const deleteWord = (): string => w().common.delete;
const contentsFailed = (): string => w().web.widgets.cProjectsPanel.deleteWorkspace.unread;

/**
 * The user's choice in the dialog, kept valid: a target that is gone falls back to the first other workspace, and «В одну колекцію» is
 * ruled out once a project's folder is found missing (`oneAvailable`). `choose` patches what a control changed. `note` is the word of a
 * refusal, about the mode it came in, so a change of mode drops it; `shownNote` is what the dialog says: `note`, else, in a move, why
 * «В одну колекцію» is gone.
 */
function useDeleteChoice(
  workspace: ShallowRef<Workspace | null>,
  missing: Ref<readonly string[] | null>,
) {
  const workspaces = useWorkspaces();
  const picked = ref<DeleteChoice>({ ...DEFAULT_DELETE_CHOICE });
  /** The workspaces a move can go into: the user's other ones, in the menu's order. */
  const targets = computed(() =>
    normalWorkspaces(workspaces.data.value).filter((one) => one.id !== workspace.value?.id),
  );
  const oneAvailable = computed(() => missing.value === null);
  const note = ref<string | null>(null);
  const choice = computed<DeleteChoice>(() => ({
    ...picked.value,
    into: targets.value.some((one) => one.id === picked.value.into)
      ? picked.value.into
      : (targets.value[0]?.id ?? null),
    keep: oneAvailable.value ? picked.value.keep : 'projects',
  }));
  return {
    targets,
    oneAvailable,
    choice,
    note,
    shownNote: computed(
      () =>
        note.value ??
        (choice.value.mode === 'move' && missing.value !== null
          ? missingFoldersNote(missing.value)
          : null),
    ),
    choose: (change: Partial<DeleteChoice>) => {
      if (change.mode !== undefined && change.mode !== choice.value.mode) {
        note.value = null;
      }
      picked.value = { ...choice.value, ...change };
    },
    reset: () => {
      picked.value = { ...DEFAULT_DELETE_CHOICE };
    },
  };
}

/** What the workspace holds (`workspaces.contents`, read while the dialog is open) and the one sentence that says what the choice does to it. */
function useDeleteSentence(
  open: Ref<boolean>,
  workspace: ShallowRef<Workspace | null>,
  {
    choice,
    targets,
    retry,
  }: {
    choice: Ref<DeleteChoice>;
    targets: Ref<readonly Workspace[]>;
    retry: ShallowRef<DeleteRetry | null>;
  },
) {
  const { orpc } = useStudioApi();
  const projects = useProjects();
  const workspaces = useWorkspaces();
  const contents = useQuery(
    orpc.workspaces.contents.queryOptions({
      input: computed(() =>
        open.value && workspace.value !== null ? { id: workspace.value.id } : skipToken,
      ),
      // read on every open: not all it counts has an event (an imported reference), and an answer from the cache would ask about what no longer is
      gcTime: 0,
    }),
  );
  /** The content is read and the last read held: an older answer after a failed read is nothing to delete by. */
  const contentsKnown = computed(
    () => contents.data.value !== undefined && !contents.isError.value,
  );
  const sentence = computed(() => {
    if (contents.data.value === undefined || contents.isError.value) {
      return contents.isError.value ? contentsFailed() : '';
    }
    const into = targets.value.find((one) => one.id === choice.value.into);
    // the names the studio's own count takes (never the session's); the project a failed call made only for the target it lives in
    const normal = new Set(normalWorkspaces(workspaces.data.value).map((one) => one.id));
    return deleteSentence({
      contents: contents.data.value,
      choice: choice.value,
      intoName: choice.value.mode === 'move' && into !== undefined ? workspaceName(into) : null,
      gatherName: gatheringName(
        workspace.value?.name ?? '',
        (projects.data.value ?? []).filter((one) => normal.has(one.workspaceId)),
        retry.value?.into === choice.value.into ? retry.value : null,
      ),
    });
  });
  /** Whether the trash holds frames: «Перенести кошик» asks only when there is something to move. */
  const hasTrash = computed(() => (contents.data.value?.trashed ?? 0) > 0);
  /** Nothing inside: nothing to choose, the dialog only asks. */
  const empty = computed(
    () => contents.data.value !== undefined && isEmptyWorkspace(contents.data.value),
  );
  return { sentence, contentsKnown, hasTrash, empty };
}

/** The lists read afresh after a delete, the gone workspace's `contents` left out: its NOT_FOUND comes only after a retry, which nobody should wait for. */
const refreshAfterDelete = (
  queryClient: ReturnType<typeof useQueryClient>,
  orpc: ReturnType<typeof useStudioApi>['orpc'],
): Promise<unknown> =>
  Promise.all(
    [orpc.workspaces.list.key(), orpc.projects.key(), orpc.frames.key()].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );

/** What the second press names after a failed delete into one project that names `project`: none when the refusal is about the project the call named itself. */
function retryAfter(
  failure: { project: ProjectId | null; projectRefused: boolean },
  fate: Extract<WorkspaceDeleteFate, { kind: 'move' }>,
): DeleteRetry | null {
  return failure.project === null || (failure.projectRefused && failure.project === fate.project)
    ? null
    : { project: failure.project, into: fate.into };
}

/** The dialog's title: the workspace as the window names it (the seeded one reads the tree's word). */
const deleteTitle = (workspace: Workspace | null): string =>
  w().web.widgets.cProjectsPanel.deleteWorkspace.title(
    workspace === null ? '' : workspaceName(workspace),
  );

/**
 * The delete wizard of a workspace as one dialog's state: `ask(workspace)` opens it on «Видалити назавжди», the
 * content is read (`workspaces.contents`) and said in one sentence under the choices (`sentence`), and `confirm()` sends the chosen fate.
 * A refusal keeps the dialog open with its word (`note`); a delete into one project that stopped midway remembers the project it made
 * (`retry`), so the second press fills the same one; `root-missing` takes «В одну колекцію» away (`oneAvailable`; the move says why), a purge and
 * moving the projects stay open. A success closes the dialog and tells `onDone` where to look next (no undo: it was asked first).
 * Call it in `setup`.
 */
export function useDeleteWorkspace(onDone: (done: WorkspaceDeleted) => void) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const open = ref(false);
  const workspace = shallowRef<Workspace | null>(null);
  const retry = shallowRef<DeleteRetry | null>(null);
  const missing = ref<readonly string[] | null>(null);
  const busy = ref(false);
  const { targets, oneAvailable, choice, note, shownNote, choose, reset } = useDeleteChoice(
    workspace,
    missing,
  );
  const { sentence, contentsKnown, hasTrash, empty } = useDeleteSentence(open, workspace, {
    choice,
    targets,
    retry,
  });

  /** Opens the dialog for `target`, as fresh as the first time, but for the project a stopped delete of the same workspace made: asking again fills it. */
  function ask(target: Workspace): void {
    if (workspace.value?.id !== target.id) {
      retry.value = null;
    }
    workspace.value = target;
    reset();
    missing.value = null;
    note.value = null;
    busy.value = false;
    open.value = true;
  }

  /** The delete refused or stopped midway: the dialog says why, and keeps what a second press needs. */
  function fail(error: unknown, fate: WorkspaceDeleteFate): void {
    const failure = deleteFailure(error);
    note.value = failure.note;
    missing.value = failure.missing ?? missing.value;
    // a refusal before the first write names no project: the one an earlier call made stays the retry's
    if (fate.kind === 'move' && fate.keep === 'one' && failure.project !== null) {
      retry.value = retryAfter(failure, fate);
    }
  }

  /** Sends the chosen fate; the dialog closes on success and `onDone` gets the workspace to show. */
  async function confirm(): Promise<void> {
    const deleted = workspace.value;
    const fate = deleteFate(choice.value, retry.value);
    if (deleted === null || fate === null || busy.value) {
      return;
    }
    busy.value = true;
    note.value = null;
    try {
      await client.workspaces.delete({ id: deleted.id, fate });
    } catch (error) {
      fail(error, fate);
      busy.value = false;
      return;
    }
    const target = fate.kind === 'move' ? fate.into : (targets.value[0]?.id ?? null);
    busy.value = false;
    open.value = false;
    showToast({ text: w().web.widgets.cProjectsPanel.deleteWorkspace.done(deleted.name) });
    await refreshAfterDelete(queryClient, orpc);
    if (target !== null) {
      onDone({ deleted: deleted.id, target, moved: fate.kind === 'move' });
    }
  }

  return {
    open,
    title: computed(() => deleteTitle(workspace.value)),
    confirmLabel: computed(() => (empty.value ? deleteWord() : deleteConfirmLabel(choice.value))),
    ready: computed(() => contentsKnown.value && deleteFate(choice.value, retry.value) !== null),
    choice,
    targets,
    oneAvailable,
    sentence,
    hasTrash,
    empty,
    note: shownNote,
    busy,
    ask,
    choose,
    confirm,
  };
}
