import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { checkLine } from './check-line.ts';
import { helperCell } from './helper-cell.ts';
import { useHelperChoice } from './helper-choice.ts';
import { useLlmCheck, useLlmInstalled, useLlmServer } from './queries.ts';

/**
 * Everything that reads and sets the prompt helper, wired once for the «Асистент» section and the parameters panel's «Асистент»
 * cell: the settings (`settings.get`, the same query as `entities/settings` `useSettings`, which a slice of this layer may not import), the
 * installed models, the server, the connection check of the other server (asked only while it is the source), the saved `llm` block with its
 * source (`external` until the settings arrive), the active id, `cell` (what the panel's cell says), and the one `settings.set` per change
 * (`commit`, `choose` an installed id, `connect`, `disconnect`, `pickServerModel`: the toast with [Скасувати]).
 */
export function useHelper() {
  const { orpc } = useStudioApi();
  const settings = useQuery(orpc.settings.get.queryOptions());
  const installed = useLlmInstalled();
  const server = useLlmServer();
  const saved = computed(() => settings.data.value?.llm ?? null);
  const source = computed(() => saved.value?.source ?? 'external');
  const activeId = computed(() => saved.value?.local?.active);
  const models = computed(() => installed.data.value?.models ?? []);
  // one query with the section's own check: nothing is asked of a server until the settings say it is the helper
  const check = useLlmCheck(() => saved.value !== null && source.value === 'external');
  const cell = computed(() =>
    helperCell(models.value, {
      source: source.value,
      active: activeId.value,
      server: server.data.value,
      check: checkLine(check.data.value, check.isError.value),
      listed: check.data.value?.ok === true ? (check.data.value.models ?? []) : [],
      model: saved.value?.model,
    }),
  );
  const choice = useHelperChoice();

  return {
    settings,
    installed,
    server,
    saved,
    source,
    activeId,
    models,
    cell,
    commit: choice.commit,
    /** The cell's switch on: the other server answers the helper. */
    connect: choice.connect,
    /** The cell's switch off: the studio's own active model answers the helper again. */
    disconnect: choice.disconnect,
    /** Makes `id` the model the other server answers with. */
    pickServerModel: choice.pickServerModel,
    /** Makes the installed model `id` the helper. */
    choose: (id: string): Promise<void> => choice.choose(id, models.value),
  };
}
