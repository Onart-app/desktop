import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { appShellBridge } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { ShellAutostart } from '../../shared/lib/index.ts';

const KEY = ['shell', 'autostart'] as const;
const OFF: ShellAutostart = { available: false, enabled: false };

/**
 * The «Запускати разом із Windows» switch of the «Застосунок» section (a `c-switch` in a `c-setting-row`). The state is Windows' own, read through
 * the shell's bridge and never assumed: it is read when the section opens and again whenever the window gets focus back, so a
 * change made from the tray or in Windows' «Автозавантаження» shows. A pick writes, and the switch shows what the shell
 * READ BACK; a write that did not take (or a bridge that threw) puts the switch back and says «Не збережено». With no
 * login item (`available: false`, a dev run) the row is hidden.
 */
export function useAutostart() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<ShellAutostart> => (await appShellBridge()?.getAutostart()) ?? OFF,
    staleTime: 0,
  });
  /** The value being written, shown until the read-back arrives. */
  const writing = ref<boolean | null>(null);

  const available = computed(() => query.data.value?.available === true);
  const on = computed(() => writing.value ?? query.data.value?.enabled === true);

  /** Writes the switch; the answer is what Windows has now. */
  async function pick(next: boolean): Promise<void> {
    const bridge = appShellBridge();
    if (bridge === undefined || writing.value !== null || next === on.value) {
      return;
    }
    writing.value = next;
    try {
      const state = await bridge.setAutostart(next);
      queryClient.setQueryData(KEY, state);
      if (state.enabled !== next) {
        showToast({ text: w().web.widgets.cSettingsApp.notSaved, failed: true });
      }
    } catch {
      showToast({ text: w().web.widgets.cSettingsApp.notSaved, failed: true });
    } finally {
      writing.value = null;
    }
  }

  function onFocus(): void {
    if (writing.value === null) {
      void query.refetch();
    }
  }
  onMounted(() => {
    window.addEventListener('focus', onFocus);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('focus', onFocus);
  });

  return { query, available, on, pick };
}
