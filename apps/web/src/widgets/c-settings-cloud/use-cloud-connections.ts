import { CONNECTION_MODELS_MAX, LlmBaseUrlSchema } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { useSettings } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { errorReason } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { connectionModelsView, togglePicked } from './connection-models.ts';
import { useKeyField } from './use-cloud-providers.ts';

import type { KeyFieldState } from './use-cloud-providers.ts';
import type { RemoteProtocolId } from '@onart/contracts';

/** What judges a typed address before it is sent: the contract's own schema of the address. */
interface AddressCheck {
  safeParse: (text: unknown) => { success: boolean };
}

/**
 * Why a connection was not made: the service refused the key, could not be reached, did not answer in time or sent the call to another
 * address (a call with the key follows no redirect), the address is no address, or anything else.
 */
type ConnectRefusal = 'auth' | 'unreachable' | 'timeout' | 'redirected' | 'address' | 'failed';

/** The words of a refused connect, on its key's label line; none while nothing was refused. */
function connectRefusalWord(refusal: ConnectRefusal | null): string | undefined {
  const t = w().web.widgets.cSettingsCloud;
  const words: Record<ConnectRefusal, string> = {
    auth: t.keyRefused,
    unreachable: t.serviceUnreachable,
    timeout: t.serviceTimeout,
    redirected: t.serviceRedirects,
    address: t.badAddress,
    failed: t.connectionNotSaved,
  };
  return refusal === null ? undefined : words[refusal];
}

/** The refusal a failed write of a connection stands for, by the reason the studio gave. */
const refusalOf = (error: unknown): ConnectRefusal => {
  const reason = errorReason(error);
  return reason === 'auth' ||
    reason === 'unreachable' ||
    reason === 'timeout' ||
    reason === 'redirected'
    ? reason
    : 'failed';
};

/** How a connect row sends what was typed: ONE `settings.set` that checks the server first; it answers the id of the connection made. */
export type MakeConnection = (address: string, key: string) => Promise<string | undefined>;

/** The image protocol's connect: `cloud.connect`, the id the answer holds that was not there before. */
export function useImageConnect(type: () => RemoteProtocolId | undefined): MakeConnection {
  const { client } = useStudioApi();
  const settings = useSettings();
  return async (address, key) => {
    const chosen = type();
    if (chosen === undefined) {
      return undefined;
    }
    const before = new Set(settings.data.value?.cloud?.connections.map((one) => one.id));
    const answer = await client.settings.set({
      cloud: { connect: { type: chosen, address, key } },
    });
    return answer.cloud?.connections.find((one) => !before.has(one.id))?.id;
  };
}

/** The assistant's connect: `llm.connect`, the id of the server at the address typed. */
export function useServerConnect(): MakeConnection {
  const { client } = useStudioApi();
  return async (address, key) => {
    const answer = await client.settings.set({
      llm: { connect: { address, ...(key === '' ? {} : { key }) } },
    });
    const typed = LlmBaseUrlSchema.safeParse(address);
    return answer.llm.servers?.find((one) => one.address === (typed.data ?? address))?.id;
  };
}

/**
 * The row that makes a connection: the address and the key typed (write-only: the key lives here only until the check), and «Підключити»,
 * which is ONE `settings.set` (`make`) — the studio asks the server first and stores the connection only when it answers. The image protocol
 * needs both fields, the assistant's server only the address (a server of one's own takes no key). A connection that was made opens its page
 * (`open` gets its id); a refusal stays on the row until the next typing.
 */
export function useConnectForm(
  open: (id: string) => void,
  make: MakeConnection,
  need: { key: boolean; address: AddressCheck },
) {
  const address = ref('');
  const key = ref('');
  const shown = ref(false);
  const checking = ref(false);
  const refusal = ref<ConnectRefusal | null>(null);

  /** Whether the fields hold what the connection needs. */
  const ready = computed(
    () => address.value.trim() !== '' && (!need.key || key.value.trim() !== ''),
  );

  /** Asks the server and, when it answers, stores the connection and opens its page. */
  async function check(): Promise<void> {
    if (checking.value || !ready.value) {
      return;
    }
    if (!need.address.safeParse(address.value).success) {
      refusal.value = 'address';
      return;
    }
    checking.value = true;
    refusal.value = null;
    try {
      const made = await make(address.value.trim(), key.value.trim());
      address.value = '';
      key.value = '';
      shown.value = false;
      if (made !== undefined) {
        open(made);
      }
    } catch (error) {
      refusal.value = refusalOf(error);
    } finally {
      checking.value = false;
    }
  }

  /** A typed edit takes the refusal away. */
  const edit = (): void => {
    refusal.value = null;
  };

  /** The key cell's view of the form: Enter in it asks the server, and any refusal of the connect reads on its label line. */
  const keyField: KeyFieldState = {
    draft: key,
    shown,
    refused: computed(() => refusal.value !== null),
    word: computed(() => connectRefusalWord(refusal.value)),
    edit,
    submit: () => void check(),
  };

  return { address, checking, ready, check, edit, keyField };
}

/** The row that makes a connection: what `useConnectForm` gives. */
export type ConnectForm = ReturnType<typeof useConnectForm>;

/**
 * The write-only key of a stored connection: a typed key is sent as ONE `settings.set` with `connectionKey`, which the studio checks with the
 * service first (a refused key is `refused`, anything else `failed`); once stored, `stored` runs so the page asks for the models again.
 */
function useConnectionKey(id: string, stored: () => void) {
  const { client } = useStudioApi();
  return useKeyField(
    async (text) => {
      try {
        await client.settings.set({ cloud: { connectionKey: { id, key: text } } });
        stored();
        return 'stored';
      } catch (error) {
        return refusalOf(error) === 'auth' ? 'refused' : 'failed';
      }
    },
    () => w().web.widgets.cSettingsCloud.keyNotSaved,
  );
}

/**
 * A stored connection's page: the service's models (`cloud.check` with its id, read when the page opens, never stored), the picks (each press
 * is ONE `settings.set` with `connectionModels`), the name field for a model the list lacks, the write-only key replaced through
 * `connectionKey` (checked by the studio first), and its removal. A service with no list (404) leaves the name field alone.
 */
export function useConnectionPage(id: string, back: () => void) {
  const settings = useSettings();
  const { client, orpc } = useStudioApi();
  const t = () => w().web.widgets.cSettingsCloud;
  const connection = computed(() =>
    settings.data.value?.cloud?.connections.find((one) => one.id === id),
  );
  const listing = useQuery({
    ...orpc.cloud.check.queryOptions({ input: { id } }),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const picked = computed(() => connection.value?.models ?? []);
  const query = ref('');
  const expanded = ref(false);
  const typed = ref('');

  /** What the list says: still asked, the service's models, no list, or why it could not be read. */
  const state = computed<'loading' | 'listed' | 'none' | ConnectRefusal>(() => {
    if (listing.isError.value) {
      return refusalOf(listing.error.value);
    }
    if (listing.data.value === undefined) {
      return 'loading';
    }
    return listing.data.value.listed ? 'listed' : 'none';
  });
  const view = computed(() =>
    connectionModelsView(
      listing.data.value?.models ?? [],
      picked.value,
      query.value,
      expanded.value,
    ),
  );

  /** Stores the models the connection holds; a refusal puts the row back and says so. */
  async function store(models: string[]): Promise<void> {
    try {
      await client.settings.set({ cloud: { connectionModels: { id, models } } });
    } catch {
      showToast({ text: t().modelsNotSaved, failed: true });
    }
  }

  const keyField = useConnectionKey(id, () => {
    void listing.refetch();
  });

  /** Removes the connection with its key, then goes back to the block. */
  async function remove(): Promise<void> {
    try {
      await client.settings.set({ cloud: { disconnect: id } });
      back();
    } catch {
      showToast({ text: t().connectionNotRemoved, failed: true });
    }
  }

  return {
    connection,
    state,
    view,
    picked,
    query,
    expanded,
    typed,
    keyField,
    remove,
    /** Presses a model's row: it joins the menu's models or leaves them. */
    pick: (name: string): Promise<void> => store(togglePicked(picked.value, name)),
    /** Adds the typed name as a model the list lacks. */
    async add(): Promise<void> {
      const name = typed.value.trim();
      if (name === '' || name.length > 200 || picked.value.length >= CONNECTION_MODELS_MAX) {
        return;
      }
      typed.value = '';
      if (!picked.value.includes(name)) {
        await store([...picked.value, name]);
      }
    },
  };
}
