<script setup lang="ts">
import { useMutation, useQueryClient } from '@tanstack/vue-query';

import { useStudioApi } from '../../../shared/api/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { showToast } from '../../../shared/ui/index.ts';
import CProjectRow from '../c-project-row/index.vue';
import { projectAddFlips } from '../add-act.ts';
import { freshProjectInput } from '../create.ts';
import { useProjects } from '../queries.ts';
import { conflictLine, errorReason, recordAct, refusalToast } from '../../../shared/lib/index.ts';

import type { ProjectId, WorkspaceId } from '@onart/contracts';

const t = () => w().web.entities.project;

/**
 * `<c-project-new :workspace-id @created />` — «Нова колекція», the first row of the left panel's fixed foot: a press makes the project at
 * once under the first free «Нова колекція» name, in the workspace's place (as a collection or a workspace is made), and says which one
 * it is with `created`; the list then opens its name for typing, selected. The folder is made by the studio, so the last project
 * deleted leaves a new project possible. One row of the history undoes it while the project is still empty.
 */
const props = defineProps<{
  /** The workspace on screen: the new project is added to it; null while it is not known (the studio then picks). */
  workspaceId: WorkspaceId | null;
}>();
const emit = defineEmits<{
  /** The project was added and the list holds it. */
  created: [projectId: ProjectId];
}>();

const { client, orpc } = useStudioApi();
const queryClient = useQueryClient();
const projects = useProjects();

const add = useMutation(orpc.projects.add.mutationOptions());

/** Makes the project; a refusal is a short toast. */
async function create(): Promise<void> {
  if (add.isPending.value) {
    return;
  }
  try {
    const input = freshProjectInput(projects.data.value ?? [], props.workspaceId);
    const made = await add.mutateAsync(input);
    recordAct({
      label: t().acts.added(made.name),
      mark: 'project',
      ...projectAddFlips({ client, orpc, queryClient }, made, input),
    });
    // The row must be in the list before it is opened, or the list would not find it.
    await queryClient.invalidateQueries({ queryKey: orpc.projects.key() });
    emit('created', made.id);
  } catch (error) {
    showToast(refusalToast(conflictLine(errorReason(error)), t().acts.addFailed));
  }
}
</script>

<template>
  <c-project-row
    icon="project-add"
    :label="t().newCollection"
    quiet
    data-testid="new-project"
    @click="() => void create()"
  />
</template>
