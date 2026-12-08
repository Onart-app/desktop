import { DEFAULT_CLOUD_SETTINGS, REMOTE_PROVIDER_IDS, REMOTE_SERVICE_IDS } from '@onart/contracts';
import { computed, ref } from 'vue';

import {
  useSecretWrite,
  useSettings,
  useSettingsReadOnly,
  useSettingSwitch,
} from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { isEscape, oneAtATime, portFieldListeners } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useSpendLimit } from './use-spend-limit.ts';

import type { CloudProvider, RemoteProviderId, RemoteServiceId } from '@onart/contracts';
import type { Ref } from 'vue';

/** How a write of a key ended: stored (or forgotten), refused by the service, or not saved. */
export type KeyStored = 'stored' | 'refused' | 'failed';

/**
 * What a key cell (`c-cloud-key`) reads of its owner: the typed text and the eye, the refusal and the words it wears, and the handlers of
 * the field. `useKeyField` and the connect form's `keyField` both are one.
 */
export interface KeyFieldState {
  draft: Ref<string>;
  shown: Ref<boolean>;
  /** The key (or the connection) was refused: the label line says so. */
  refused: Readonly<Ref<boolean>>;
  /** The words of the refusal; «Ключ не підійшов» where none is given. */
  word?: Readonly<Ref<string | undefined>>;
  /** A typed edit takes the refusal away. */
  edit: () => void;
  onFocusOut?: (event: FocusEvent) => void;
  onKeydown?: (event: KeyboardEvent) => void;
  /** Enter in the cell. */
  submit?: () => void;
}

/**
 * A write-only key field and what stands round it: the key lives only in `draft` until it is sent, then the field is empty again (the studio
 * never sends it back). A key sends on leaving the field or Enter as ONE write (`store`, which answers how it ended); a key its host refused
 * leaves `refused` on until the next typing, and a write that failed otherwise says `notSaved` in a toast. Esc takes the typed text back.
 */
export function useKeyField(store: (text: string) => Promise<KeyStored>, notSaved: () => string) {
  const draft = ref('');
  const shown = ref(false);
  const refused = ref(false);
  /** A key is being checked: sent, not yet answered. */
  const pending = ref(false);

  /** Takes back what was typed and the refusal (the type was left, or Esc). */
  function reset(): void {
    draft.value = '';
    shown.value = false;
    refused.value = false;
  }

  const send = oneAtATime(async (): Promise<void> => {
    const text = draft.value.trim();
    if (text === '') {
      return;
    }
    pending.value = true;
    const outcome = await store(text).finally(() => {
      pending.value = false;
    });
    if (outcome === 'stored') {
      reset();
    } else {
      refused.value = outcome === 'refused';
      if (outcome === 'failed') {
        showToast({ text: notSaved(), failed: true });
      }
    }
  });

  const listeners = portFieldListeners(async () => {
    await send();
    return refused.value;
  });

  return {
    draft,
    shown,
    refused,
    pending,
    reset,
    onFocusOut: listeners.onFocusOut,
    /** Enter leaves the field (which sends the key); Esc takes the typed text back and keeps the modal open. */
    onKeydown: (event: KeyboardEvent): void => {
      listeners.onKeydown(event);
      if (isEscape(event) && (draft.value !== '' || refused.value)) {
        reset();
        event.preventDefault();
      }
    },
    /** A typed edit takes the refusal away. */
    edit: (): void => {
      refused.value = false;
    },
  };
}

/**
 * One named service's key state in the «Моделі зображень» block: its key field (`useKeyField`, one `settings.set` with `keys`) and `forget`
 * (the connection's remove act), which sends an empty key. A connection is on while its key is stored.
 */
function useProvider(id: RemoteServiceId, view: () => CloudProvider) {
  const write = useSecretWrite();
  const t = () => w().web.widgets.cSettingsCloud;
  const field = useKeyField(
    (text) => write({ cloud: { keys: { [id]: text } } }),
    () => t().keyNotSaved,
  );

  /** Forgets the key at once, silently (the window never held it, so there is nothing to put back); answers whether it went. */
  async function forget(): Promise<boolean> {
    if ((await write({ cloud: { keys: { [id]: '' } } })) !== 'stored') {
      showToast({ text: t().keyNotDropped, failed: true });
      return false;
    }
    return true;
  }

  return { id, view, ...field, forget };
}

/** The key state of the service `id` among `providers`, which hold one per service of the contract. */
function providerOf(
  providers: readonly ReturnType<typeof useProvider>[],
  id: RemoteServiceId,
): ReturnType<typeof useProvider> {
  const found = providers.find((one) => one.id === id);
  if (found === undefined) {
    throw new Error(`No key state for ${id}`);
  }
  return found;
}

/**
 * The «Моделі зображень» block's state (`settings.get`'s `cloud`): the connection type chosen in the selector (the first of the table until
 * another is picked) with its key field, the connections (the types whose key is stored, in the contract's order, so a new type is a
 * new choice with no new code), and the one switch that lets agents order frames at the user's expense. `readOnly` is this device's: it reads each
 * state as a fact. Call it in `setup`.
 */
export function useCloudProviders() {
  const settings = useSettings();
  const { client } = useStudioApi();
  const cloud = computed(() => settings.data.value?.cloud ?? DEFAULT_CLOUD_SETTINGS);
  // one state per named service in the contract's order; a service's key state is found by its id, never by its place
  const providers = REMOTE_SERVICE_IDS.map((id) =>
    useProvider(
      id,
      () => cloud.value.providers.find((one) => one.id === id) ?? { id, keySet: false },
    ),
  );
  // the type the selector shows: the one picked here, else the studio's active one, else the first of the table
  const picked = ref<RemoteProviderId | undefined>(undefined);
  const chosenId = computed<RemoteProviderId>(
    () => picked.value ?? cloud.value.active ?? REMOTE_PROVIDER_IDS[0],
  );
  // a protocol has no key of its own to show here: it has an address and a key of the connection being made, and its connections
  const chosen = computed(() => providers.find((one) => one.id === chosenId.value));
  /** Whether a type is connected: a service while its key is stored, a protocol while a connection of it stands. */
  const isConnected = (id: RemoteProviderId): boolean =>
    providers.find((one) => one.id === id)?.view().keySet ??
    cloud.value.connections.some((one) => one.type === id);
  /**
   * Picks a type: what was typed for the one left is taken back, so no key waits unseen. A connected type becomes the active one at once
   * (the «Модель» menu lists its models); a type with no key only opens its key field, and becomes active when its key is stored.
   */
  async function choose(id: RemoteProviderId): Promise<void> {
    chosen.value?.reset();
    picked.value = id;
    if (isConnected(id) && cloud.value.active !== id) {
      try {
        await client.settings.set({ cloud: { active: id } });
      } catch {
        showToast({ text: w().web.widgets.cSettingsCloud.activeNotSaved, failed: true });
      }
    }
  }
  const { on: agentsMaySpend, pickSwitch: setAgentsMaySpend } = useSettingSwitch(
    computed(() => cloud.value.agentsMaySpend),
    (next) => client.settings.set({ cloud: { agentsMaySpend: next } }),
  );
  return {
    chosenId,
    chosen,
    choose,
    /** The type whose models «Модель» lists (`cloud.active`); none while none is connected. */
    activeId: computed(() => cloud.value.active),
    /** One named service's key state, by its id (every service of the contract has one). */
    provider: (id: RemoteServiceId) => providerOf(providers, id),
    /** The `cloud` section as the settings show it. */
    cloud,
    /** The connected services: those whose key is stored. */
    connected: computed(() => providers.filter((one) => one.view().keySet)),
    /** Whether a connection type is connected (a protocol: a connection of it stands). */
    isConnected,
    /** The connections of the protocols. */
    connections: computed(() => cloud.value.connections),
    agentsMaySpend,
    setAgentsMaySpend,
    limit: useSpendLimit(
      () => ({ limit: cloud.value.limit, spent: cloud.value.spent }),
      async (limit) => {
        await client.settings.set({ cloud: { limit } });
      },
    ),
    readOnly: useSettingsReadOnly(),
  };
}
