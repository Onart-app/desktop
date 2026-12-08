import { LlmBaseUrlSchema } from '@onart/contracts';
import { computed, ref } from 'vue';

import { checkLine, useLlmInstalled } from '../../../entities/llm/index.ts';
import { useSettings } from '../../../entities/settings/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { w } from '../../../shared/i18n/index.ts';

import type { CheckLine } from '../../../entities/llm/index.ts';

/** The line of an address that was refused or a server that did not answer. */
const refused = (): CheckLine => ({
  kind: 'off',
  text: w().web.entities.llm.checkLine.noConnection,
});

/**
 * The first run's add row of the assistant's server: the address and the key typed, «Підключитися» (`connect`) and what the check said (`line`).
 * A press adds the server to the list through the settings' own `llm.connect` (the studio asks it for its models first and stores nothing when it
 * does not answer), then makes it the one in use; the assistant's source becomes the server only while no assistant of the studio's own is
 * installed or on its way (`localAssistant`), so a model he chose to fetch is never taken from him. A refused address or a silent server is the
 * line «Немає зʼєднання», and the typed text stays for another try.
 */
export function useAssistantConnect(localAssistant: () => boolean) {
  const { client } = useStudioApi();
  const settings = useSettings();
  const installed = useLlmInstalled();

  const url = ref('');
  const key = ref('');
  const checking = ref(false);
  const line = ref<CheckLine>({ kind: 'none' });

  const servers = computed(() => settings.data.value?.llm.servers ?? []);

  /** Whether a model of the studio's own is installed or on its way: the source stays with it. */
  const ownModel = (): boolean =>
    localAssistant() || (installed.data.value?.models.length ?? 0) > 0;

  async function connect(): Promise<void> {
    const address = LlmBaseUrlSchema.safeParse(url.value);
    if (checking.value) {
      return;
    }
    if (!address.success) {
      line.value = refused();
      return;
    }
    checking.value = true;
    line.value = { kind: 'none' };
    try {
      const before = new Set(servers.value.map((one) => one.id));
      const stored = await client.settings.set({
        llm: {
          connect: {
            address: address.data,
            ...(key.value.trim() === '' ? {} : { key: key.value }),
          },
        },
      });
      const list = stored.llm.servers ?? [];
      const added =
        list.find((one) => !before.has(one.id)) ?? list.find((one) => one.address === address.data);
      if (added === undefined) {
        line.value = refused();
        return;
      }
      line.value = checkLine(await client.settings.testLlm({ server: added.id }), false);
      // the first of the list and the one in use; the source follows only while no assistant of the studio's own stands in the way
      await client.settings.set({
        llm: { active: added.id, ...(ownModel() ? {} : { source: 'external' as const }) },
      });
      url.value = '';
      key.value = '';
    } catch {
      // a server that did not answer, or an address the studio refused, is told as the one line; nothing was stored
      line.value = refused();
    } finally {
      checking.value = false;
    }
  }

  return { url, key, checking, line, connect, servers };
}
