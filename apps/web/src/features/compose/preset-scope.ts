import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useProjectScope, useScopeAnonymous } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';

import type { PresetKind, ProjectId } from '@onart/contracts';
import type { ComputedRef } from 'vue';

/**
 * The place the saved texts of the page above live in: `projectId` is the project the page shows, or undefined where the
 * saved texts are the global ones alone — the anonymous session (its project is not in `studio.db`, so a text cannot belong to it),
 * «Обране» and «Кошик». `list(kind)` is the one query of a kind's saved texts: the project's own first, then the global ones.
 */
export function usePresetScope(): {
  projectId: ComputedRef<ProjectId | undefined>;
  list: (kind: () => PresetKind) => ReturnType<typeof useListQuery>;
} {
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();
  const projectId = computed(() =>
    anonymous.value ? undefined : (scope.projectId.value ?? undefined),
  );
  return { projectId, list: (kind) => useListQuery(kind, projectId) };
}

/** The `presets.list` query of `kind` in the place `projectId` names. */
function useListQuery(kind: () => PresetKind, projectId: ComputedRef<ProjectId | undefined>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.presets.list.queryOptions({
      input: computed(() => ({
        kind: kind(),
        ...(projectId.value === undefined ? {} : { projectId: projectId.value }),
      })),
    }),
  );
}
