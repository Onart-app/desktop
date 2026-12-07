import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useActiveJobs, useLlmTasks } from '../../../entities/frame/index.ts';
import { useProjects } from '../../../entities/project/index.ts';
import { projectName } from '../../../shared/lib/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { buildQueueRows } from './queue-model.ts';

import type { ProjectId } from '@onart/contracts';
import type { Ref } from 'vue';

/**
 * What the queue popover draws: the rows from the active jobs of every project (each job names its turn by its own
 * `prompt`, so there is no lookup and no page limit), the names of projects and models, and the calls to
 * the local LLM from `system.status`. The models are fetched only while the popover is `open`; events keep the
 * jobs live. A job with a blank prompt shows its model.
 */
export function useQueueData(open: Ref<boolean>) {
  const { orpc } = useStudioApi();
  const jobs = useActiveJobs();
  const llm = useLlmTasks();
  const projects = useProjects();
  const models = useQuery(orpc.models.list.queryOptions({ enabled: open }));

  const rows = computed(() => buildQueueRows(jobs.data.value ?? [], llm.value));

  const projectNames = computed(
    () => new Map((projects.data.value ?? []).map((project) => [project.id, projectName(project)])),
  );
  const modelNames = computed(
    () => new Map((models.data.value ?? []).map((model) => [model.id, model.name])),
  );

  return {
    rows,
    /** Whether the active jobs are still on their way (the rows are not known yet). */
    loading: computed(() => jobs.isPending.value),
    projectName: (id: ProjectId): string | undefined => projectNames.value.get(id),
    modelName: (id: string): string => modelNames.value.get(id) ?? id,
  };
}
