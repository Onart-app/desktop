<script setup lang="ts">
import { computed } from 'vue';

import { CMenu } from '../../../shared/ui/index.ts';
import { projectName } from '../../../shared/lib/index.ts';
import { collectionIcon } from '../project-line.ts';
import { useWorkspaceProjects } from '../queries.ts';
import { recentFirst, useRecentProjects } from '../recent-projects.ts';

import type { ProjectId, WorkspaceId } from '@onart/contracts';
import type { PressPoint } from '../../../shared/lib/index.ts';
import type { MenuEntry } from '../../../shared/ui/index.ts';

/**
 * `<c-project-pick v-model:open :workspace-id :anchor :hide :current :more-label @pick @more />` — the one project picker (Ctrl+P finds a project,
 * M moves frames into one): a menu of the workspace's projects with the pinned on top (the panel's order), then the others with the last used first (no divider).
 * The menu's own type-ahead is the search: letters of a name and Enter pick that project (`pick` carries its id, and the
 * project becomes the last used). `hide` leaves one project out (the one on screen, or the one the frames are in); `current` marks the open one that stays in the list. With `more-label` a
 * footer row after the list says it (`more`): the owner's way to the choices the list lacks (another workspace, a new project).
 */
const props = defineProps<{
  /** The workspace whose projects are listed. */
  workspaceId: WorkspaceId | null;
  /** Where the menu hangs from: a point, or the button it opens from. */
  anchor: HTMLElement | PressPoint | null;
  /** A project to leave out. */
  hide?: ProjectId | null;
  /** The open collection, drawn with the open folder. */
  current?: ProjectId | null;
  /** The footer row's words; no footer without them. */
  moreLabel?: string;
}>();
const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{
  /** A project was chosen. */
  pick: [projectId: ProjectId];
  /** The footer row was chosen. */
  more: [];
}>();

/** The footer row's value; a project id never equals it. */
const MORE = 'more';

const projects = useWorkspaceProjects(() => props.workspaceId);
const recent = useRecentProjects();

const entries = computed<MenuEntry[]>(() => {
  const offered = projects.value.filter((project) => project.id !== props.hide);
  // the pinned stand on top in the panel's order, the others below with the used ones first; no divider between them
  const pinned = offered.filter((project) => project.pinnedAt !== undefined);
  const others = recentFirst(
    offered.filter((project) => project.pinnedAt === undefined),
    recent.ids,
    null,
  );
  const rows: MenuEntry[] = [...pinned, ...others].map((project) => ({
    value: project.id,
    label: projectName(project),
    icon: collectionIcon(project, project.id === props.current),
  }));
  if (props.moreLabel !== undefined) {
    rows.push('sep', { value: MORE, label: props.moreLabel, icon: 'project-move', action: true });
  }
  return rows;
});

function onAction(value: string): void {
  if (value === MORE) {
    emit('more');
    return;
  }
  recent.note(value as ProjectId);
  emit('pick', value as ProjectId);
}
</script>

<template>
  <c-menu
    v-model:open="open"
    mode="action"
    :anchor="anchor"
    :entries="entries"
    @action="onAction"
  />
</template>
