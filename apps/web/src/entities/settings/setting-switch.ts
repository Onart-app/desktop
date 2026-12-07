import { ref, watch } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { Ref } from 'vue';

/**
 * A switch that is one setting (the LAN switch, «MCP-сервер», «Обслуговування»): `on` follows `stored` (the query cache's value, so a change made anywhere
 * moves it), a pick sets it at once and sends it with `send` (ONE `settings.set` with the key that changed); a refusal puts the
 * switch back and says «Не збережено».
 */
export function useSettingSwitch(
  stored: Readonly<Ref<boolean>>,
  send: (on: boolean) => Promise<unknown>,
) {
  const on = ref(false);
  watch(
    stored,
    (now) => {
      on.value = now;
    },
    { immediate: true },
  );

  async function pickSwitch(next: boolean): Promise<void> {
    if (next === on.value) {
      return;
    }
    on.value = next;
    try {
      await send(next);
    } catch {
      on.value = stored.value;
      showToast({ text: w().web.entities.workspace.look.notSaved, failed: true });
    }
  }

  return { on, pickSwitch };
}
