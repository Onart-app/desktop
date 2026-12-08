import { useQuery } from '@tanstack/vue-query';
import { computed, watch } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { useEngineAct } from '../../shared/lib/index.ts';
import { bannerOf } from './hardware.ts';

import type { HardwareSummary } from '@onart/contracts';

/**
 * Where the engine environment stands (`environment.status`). `app/event-cache.ts` writes every
 * `environment.status` event into it, so the install's steps arrive without a refetch. Several places read
 * it: the engine card in «Застосунок» › «Теки», the gear's dot, the status line, the generate toast and the first-run wizard.
 * It also keeps this PC's hardware tier from the cached `system.status` and the switch «Локальна генерація» from `settings.get` for the places that are no component (`useEngineAct`: the engine-missing toast,
 * the generate gate), so the act they offer fits the PC from the first press; the tier is read from the status the top bar already holds, no read of its own.
 */
export function useEnvironment() {
  const { orpc } = useStudioApi();
  const system = useQuery(orpc.system.status.queryOptions());
  const settings = useQuery(orpc.settings.get.queryOptions());
  const kept = useEngineAct();
  watch(() => system.data.value?.hardware?.tier, kept.keep, { immediate: true });
  // the switch «Локальна генерація» rides on the settings: every place that offers the download follows it as it flips
  watch(() => settings.data.value?.engine?.local, kept.keepLocal, { immediate: true });
  return useQuery(orpc.environment.status.queryOptions());
}

/**
 * The banner of the model catalogs (`bannerOf`) from the cached `system.status` and the engine's status: the catalog asks for no read of the PC
 * of its own, so opening it never waits for one; null while the status is cold or when the banner has nothing to say.
 */
export function useCatalogBanner() {
  const { orpc } = useStudioApi();
  const system = useQuery(orpc.system.status.queryOptions());
  const environment = useEnvironment();
  const kept = useEngineAct();
  return computed(() =>
    bannerOf(system.data.value?.hardware, environment.data.value, {
      download: true,
      local: kept.local,
    }),
  );
}

/**
 * What this PC runs locally, read afresh each time a screen that asks for it opens (`system.hardware` with `refresh`: the studio
 * reads the PC again unless it did a few seconds ago) and again when an install ends, since the engine's own device figure then
 * decides the budget. While the read is on its way the cached summary of `system.status` stands in; `undefined` until either answers.
 * Call it in `setup`.
 */
export function useHardware() {
  return useHardwareReport().summary;
}

/**
 * What {@link useHardware} reads, with the facts the studio read (the drives' free room among them): `summary` as `useHardware` answers,
 * `facts` the PC's facts, undefined until the read answers (or null when it failed). Call it in `setup`.
 */
export function useHardwareReport() {
  const { orpc } = useStudioApi();
  const environment = useEnvironment();
  const system = useQuery(orpc.system.status.queryOptions());
  const kept = useEngineAct();
  const report = useQuery(
    orpc.system.hardware.queryOptions({ input: { refresh: true }, staleTime: 0 }),
  );
  watch(
    () => environment.data.value?.state,
    (now, before) => {
      if (before === 'installing' && now !== 'installing') {
        void report.refetch();
      }
    },
  );
  const summary = computed<HardwareSummary | undefined>(
    () => report.data.value ?? system.data.value?.hardware,
  );
  watch(() => summary.value?.tier, kept.keep, { immediate: true });
  return { summary, facts: computed(() => report.data.value?.facts) };
}
