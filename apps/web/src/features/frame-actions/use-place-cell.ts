import { w } from '../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import {
  projectsOf,
  useProjects,
  useScopeAnonymous,
  useScopeWorkspace,
} from '../../entities/project/index.ts';
import {
  keepPlaces,
  normalWorkspaces,
  useWorkspaces,
  useWorkspaceStore,
  workspaceChoice,
} from '../../entities/workspace/index.ts';

import type { WorkspaceId } from '@onart/contracts';

/**
 * The «Простір» cell over the projects' of the dialog where frames go (restore, move, the anonymous session's keep): the
 * workspaces to choose from, the one chosen and its projects. `begin` chooses the workspace the dialog starts on: the one on screen,
 * in the anonymous session the one the user kept into last (`keptId`, else the one shown last). `choose`
 * replaces the projects with the picked workspace's; only the session's keep remembers the pick (`keptId`), everywhere else
 * the next dialog starts on the workspace on screen again. `entry` is the cell for `c-restore-dialog`'s `place`, absent with one
 * workspace (a choice of one is not drawn, ui-controls). Call it in `setup`.
 */
export function usePlaceCell() {
  const projects = useProjects();
  const workspaces = useWorkspaces();
  const store = useWorkspaceStore();
  const onScreen = useScopeWorkspace();
  const anonymous = useScopeAnonymous();

  const chosen = ref<WorkspaceId | null>(null);
  // the session offers the one kept into last first; a workspace keeps the user's own order
  const places = computed(() =>
    anonymous.value
      ? keepPlaces(workspaces.data.value, store.keptId ?? store.lastId)
      : normalWorkspaces(workspaces.data.value),
  );
  const here = computed(() => projectsOf(projects.data.value, chosen.value));

  /** Whether the chosen workspace is not the one on screen: its projects are not the ones the user sees (false where no page has one). */
  const elsewhere = computed(() => onScreen.value !== null && chosen.value !== onScreen.value);

  /** The cell `c-restore-dialog` draws over the projects (its `place`); absent while there is no choice to make. */
  const entry = computed(() =>
    places.value.length > 1
      ? {
          label: w().web.features.frameActions.workspaceLabel,
          entries: places.value.map(workspaceChoice),
          value: chosen.value ?? '',
        }
      : undefined,
  );

  /** Chooses the workspace a dialog starts on: the one on screen, else (the session's is no place to keep into) the first. */
  function begin(): void {
    const start = anonymous.value
      ? undefined
      : places.value.find((one) => one.id === onScreen.value);
    chosen.value = (start ?? places.value[0])?.id ?? null;
  }

  /** The cell's pick (`update:modelValue`): that workspace's projects replace the list. */
  function choose(value: string | readonly string[] | null): void {
    if (typeof value === 'string') {
      chosen.value = value as WorkspaceId;
      if (anonymous.value) {
        store.keptId = chosen.value;
      }
    }
  }

  return { chosen, projects: here, elsewhere, entry, begin, choose };
}
