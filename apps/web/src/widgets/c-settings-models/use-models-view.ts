import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import { modelFilesView, useModelDownloadsStore } from '../../entities/model-files/index.ts';
import { useModelsDoor, useSettings, useSettingsReadOnly } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { isLoopbackHost } from '../../shared/lib/index.ts';
import { useModelActions } from './use-model-actions.ts';
import { useModelVariant } from './use-model-variant.ts';

import type { ModelTargetFiles } from '@onart/contracts';

/**
 * Everything the file groups of the section need besides their listing: the names of the models (`models.list`), the folders in force,
 * the picked variants (`settings.get`), the session's failures and run, and the buttons' actions. The same wiring serves «Встановлені» (the
 * listing of every installed model) and a card's «Файли» (the listing of that one model), so the two never differ. `files` hands over the listing; the form
 * follows the device, not the width: the variant picks are settings (`readOnly` while its right «Налаштування» is off), the downloads, stops and deletes follow the right «Моделі» (`door`).
 * `view` is `modelFilesView` of the listing, null until it has arrived.
 */
export function useModelsView(files: () => readonly ModelTargetFiles[] | undefined) {
  const { orpc } = useStudioApi();
  const list = useQuery(orpc.models.list.queryOptions());
  const settings = useSettings();
  const store = useModelDownloadsStore();
  const readOnly = useSettingsReadOnly();
  const door = useModelsDoor();
  // a damaged copy's path is the PC's
  const pc = isLoopbackHost(window.location.hostname);
  const actions = useModelActions(files);

  const variants = useModelVariant(
    () => settings.data.value?.models.variants,
    () => settings.dataUpdatedAt.value,
  );

  /** The variant each role was picked, pending picks included; a role on «Автоматично» has none; nothing until the settings are read (the listing's `chosen` flags speak then). */
  const picked = computed(() =>
    settings.data.value === undefined
      ? undefined
      : Object.fromEntries(
          (files() ?? []).map((one) => [
            one.id,
            Object.fromEntries(
              one.files.flatMap((file) => {
                const pick = variants.variantOf(one.id, file.role);
                return file.variant === undefined || pick === undefined
                  ? []
                  : [[file.role, pick] as const];
              }),
            ),
          ]),
        ),
  );

  const view = computed(() => {
    const listing = files();
    return listing === undefined
      ? null
      : modelFilesView(listing, {
          names: Object.fromEntries((list.data.value ?? []).map((model) => [model.id, model.name])),
          failures: store.failures,
          variants: picked.value,
        });
  });

  return { view, readOnly, door, pc, actions, variants };
}
