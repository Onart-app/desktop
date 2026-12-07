import { HISTORY_DEPTH } from '@onart/contracts';
import { computed, ref, watch } from 'vue';

import { useSettings } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useDelayedCommit } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

/** The one key of the delayed commit: the slider is a single control. */
const DEPTH = 'depth';

/**
 * The state and commit of «Дій в історії»: the depth the settings hold, the slider's value while it moves, and ONE
 * `settings.set` 300 ms after the last move (a leaving page sends a move still waiting). The depth is a setting of the journal itself,
 * so the change records no row: it goes straight to the client, not through `useSettingActs`, and the grey rows stay. A refusal puts the
 * slider back and says «Не збережено». The view follows `settings.changed`; the journal itself follows it too (`app/act-depth.ts`),
 * so nothing here touches the history's store.
 */
export function useHistoryDepth() {
  const settings = useSettings();
  const { client } = useStudioApi();
  const stored = computed(() => settings.data.value?.history?.depth ?? HISTORY_DEPTH.default);
  const depth = ref(stored.value);

  async function send(): Promise<void> {
    const value = depth.value;
    if (value === stored.value) {
      return;
    }
    try {
      await client.settings.set({ history: { depth: value } });
    } catch {
      depth.value = stored.value;
      showToast({ text: w().web.widgets.cSettingsHistory.notSaved, failed: true });
    }
  }

  const { schedule, pending } = useDelayedCommit<typeof DEPTH>(send);

  watch(stored, (value) => {
    if (!pending(DEPTH)) {
      depth.value = value;
    }
  });

  watch(depth, (value) => {
    if (value !== stored.value) {
      schedule(DEPTH);
    }
  });

  return { settings, depth, stored };
}
