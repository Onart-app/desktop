import { computed, watch } from 'vue';

import { showToast } from '../../shared/ui/index.ts';
import { checkLine } from './check-line.ts';
import { soleModel } from './model-choices.ts';
import { useLlmCheck } from './queries.ts';

import type { LlmSettings, LlmSettingsPatch } from '@onart/contracts';
import type { Refusal } from './refusal.ts';

/** What {@link useServerCheck} reads of the helper: the saved `llm` block and the one `settings.set` of a patch of it (`useHelper`). */
export interface ServerCheckSource {
  saved: { readonly value: LlmSettings | null };
  commit: (patch: LlmSettingsPatch, label?: string) => Promise<Refusal | null>;
}

/**
 * The connection check of the assistant's other server, wired once for the sections that show it («Хмарні моделі» and the assistant's catalog, whose status line says whether the server answers): the check runs while the settings are
 * known and is asked again when the address or the key changes, `line` and `checking` say its state, a server that lists exactly one model is settled with it (the page has no «Модель» cell; it loads nothing), and `verify` is
 * «Підключитися»: the check again, a server that still does not answer said once in a toast (the status mark does not change then).
 */
export function useServerCheck({ saved, commit }: ServerCheckSource) {
  const check = useLlmCheck(
    () => saved.value !== null,
    () => saved.value?.active,
  );
  const checking = computed(() => check.isFetching.value || check.isPending.value);
  const line = computed(() => checkLine(check.data.value, check.isError.value));
  const checkedModels = computed(() =>
    check.data.value?.ok === true ? (check.data.value.models ?? []) : [],
  );
  watch(
    [checkedModels, () => saved.value?.model],
    ([listed, stored]) => {
      const only = soleModel(stored, listed);
      if (only !== null) {
        void commit({ model: only });
      }
    },
    { immediate: true },
  );
  watch(
    [() => saved.value?.baseUrl, () => saved.value?.apiKeySet, () => saved.value?.active],
    ([, , server], [before, , serverBefore]) => {
      // the first arrival of the settings is not a change, and another server in use is a query of its own, asked by itself
      if (before !== undefined && server === serverBefore) {
        void check.refetch();
      }
    },
  );
  // the knobs a server reports belong to the chosen model: a pick asks again, unless the server has one model (its report is the same for it) or nothing was asked yet
  watch(
    () => saved.value?.model,
    () => {
      if (check.data.value !== undefined && checkedModels.value.length !== 1) {
        void check.refetch();
      }
    },
  );

  const off = (): boolean => line.value.kind === 'off';

  async function verify(): Promise<void> {
    const wasOff = off();
    await check.refetch();
    const now = line.value;
    if (wasOff && now.kind === 'off') {
      showToast({ text: now.text });
    }
  }

  /** A key replaced with one that leaves `apiKeySet` as it was: the new key is checked too, with no second request while one runs. */
  const recheck = (): Promise<unknown> => check.refetch({ cancelRefetch: false });

  return { line, checking, verify, recheck };
}
