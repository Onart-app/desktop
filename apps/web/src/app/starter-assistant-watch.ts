import { computed, watch } from 'vue';

import {
  starterRepo,
  starterToChoose,
  useLlmHubList,
  useLlmInstalled,
  useStarterAsk,
} from '../entities/llm/index.ts';
import { useSettings } from '../entities/settings/index.ts';
import { useStudioApi } from '../shared/api/index.ts';

/**
 * What the app does about the first run's assistant by itself (the app root calls it once): once it was asked for (`useStarterAsk`)
 * and its file lands while no assistant is chosen, it becomes the chosen one, whether or not the first-run window is still open. A
 * choice only: nothing is loaded, and an assistant chosen meanwhile is never replaced. The shortlist is read only while it waits.
 */
export function useStarterAssistantWatch(): void {
  const { client } = useStudioApi();
  const ask = useStarterAsk();
  const list = useLlmHubList(
    () => ({ search: null, sort: 'recommended', filters: {}, installed: false, narrow: '' }),
    () => ask.asked,
  );
  const installed = useLlmInstalled();
  const settings = useSettings();
  const repo = computed(() => starterRepo(list.data.value?.pages[0]?.items ?? []));
  const toChoose = computed(() =>
    repo.value === undefined
      ? null
      : starterToChoose(
          repo.value,
          installed.data.value?.models ?? [],
          settings.data.value?.llm ?? {},
        ),
  );
  watch(toChoose, (id) => {
    if (ask.asked && id !== null) {
      ask.asked = false;
      // the studio's own model answers from now on: with no assistant chosen there is no server's choice to keep
      void client.settings.set({ llm: { source: 'studio', local: { active: id } } });
    }
  });
}
