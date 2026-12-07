import { computed, ref, watch } from 'vue';

import { w } from '../../shared/i18n/index.ts';

import { useHelperChoices, useImageModels } from '../../entities/helpers/index.ts';
import { useSettings } from '../../entities/settings/index.ts';
import { useDraftStore } from '../../features/compose/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { decoderCell, decoderPatch } from './sharp-previews-view.ts';

import type { DecoderPick } from './sharp-previews-view.ts';

/** What a leaf of `previews` holds when it was never set: no decoder pick (the empty word forgets the key). */
const emptyWord = (path: readonly string[]): string | boolean =>
  path.at(-1) === 'decoder' ? '' : false;

/**
 * The state and acts of the «Декодер превʼю» cell of «Локальний рушій»: the stored choice (`previews.sharp` and `previews.decoder` from `settings.get`: «Вимкнено» is off,
 * «Авто» is on with no file, a decoder is on with its file), the installed decoders the menu lists (`helpers.list`, from the cache) with the models each fits and the panel's chosen
 * model «Авто» names. Nothing here fetches a file: the catalog is the way to one. A pick is one `settings.set`, recorded in the history; a refusal puts it back and says «Не збережено».
 */
export function useSharpPreviews() {
  const settings = useSettings();
  const acts = useSettingActs();
  const rows = useHelperChoices('preview-decoder');
  const models = useImageModels();
  const draft = useDraftStore();

  const stored = computed<DecoderPick>(() => ({
    sharp: settings.data.value?.previews?.sharp ?? false,
    decoder: settings.data.value?.previews?.decoder,
  }));
  // a pressed choice shows at once and gives way to the stored one when that changes (or the studio refuses)
  const pressed = ref<DecoderPick | null>(null);
  watch(stored, () => {
    pressed.value = null;
  });
  const pick = computed(() => pressed.value ?? stored.value);
  const model = computed(() => models.data.value?.find((one) => one.id === draft.modelId));
  const cell = computed(() => decoderCell(pick.value, rows.data.value?.items ?? [], model.value));

  /** Makes the menu value `value` the choice: one `settings.set`; the same choice again sends nothing. */
  async function choose(value: string): Promise<void> {
    const patch = decoderPatch(value);
    if (patch === null || value === cell.value.value) {
      return;
    }
    const label =
      cell.value.entries.flatMap((entry) =>
        typeof entry !== 'string' && 'value' in entry && entry.value === value ? [entry.label] : [],
      )[0] ?? value;
    const before = pick.value;
    pressed.value = {
      sharp: patch.sharp ?? before.sharp,
      decoder: patch.decoder === undefined ? before.decoder : patch.decoder || undefined,
    };
    try {
      await acts.act(
        { previews: patch },
        `${w().web.shared.lib.engineWords.previewDecoderName}: ${label}`,
        {
          absent: emptyWord,
        },
      );
    } catch {
      pressed.value = null;
      showToast({ text: w().web.widgets.cSettingsHelperPicks.notSaved, failed: true });
    }
  }

  return { cell, choose };
}
