import { w } from '../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { useSettings, useSettingSwitch } from '../../entities/settings/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { maintenanceView, messagePatch } from './agent-view.ts';

const t = () => w().web.widgets.cSettingsAgent;

/**
 * The state and actions of the «Обслуговування» row of the «Агент» section: the user's switch and his message to the
 * agents. The stored values come from `settings.get` (the query cache; `settings.changed` refreshes it), never from a copy; a
 * commit is ONE `settings.set` with only the key that changed. A refusal puts the switch back and says «Не збережено».
 */
export function useMaintenance() {
  const settings = useSettings();
  const acts = useSettingActs();

  const view = computed(() => maintenanceView(settings.data.value?.agent?.maintenance));

  const stored = computed(() => view.value.on);
  const { on, pickSwitch } = useSettingSwitch(stored, (next) =>
    acts.act(
      { agent: { maintenance: { enabled: next } } },
      next ? t().maintenance.on : t().maintenance.off,
    ),
  );

  const text = ref('');
  watch(
    () => view.value.message,
    (now, was) => {
      // a message typed since the last stored one is the user's unsent edit: the echo of the commit before it must not take it away
      if (was === undefined || text.value === was || text.value === now) {
        text.value = now;
      }
    },
    { immediate: true },
  );

  /** A commit of the message: focus left the field or Enter. Never refused (any text up to the cap is fine), so it answers `false`. */
  async function commitMessage(): Promise<boolean> {
    const patch = messagePatch(text.value, settings.data.value?.agent?.maintenance);
    if (patch === null) {
      text.value = view.value.message;
      return false;
    }
    try {
      await acts.act(patch, t().maintenance.messageChanged);
    } catch {
      text.value = view.value.message;
      showToast({ text: t().notSaved, failed: true });
    }
    return false;
  }

  return { on, text, pickSwitch, commitMessage };
}
