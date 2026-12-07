import { CONNECTION_MODELS_MAX, ConnectionAddressSchema } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { useSettings } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { errorReason } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { connectionModelsView, togglePicked } from './connection-models.ts';
import { useKeyField } from './use-cloud-providers.ts';

import type { RemoteProtocolId } from '@onart/contracts';

/**
 * Why a connection was not made: the service refused the key, could not be reached, did not answer in time or sent the call to another
 * address (a call with the key follows no redirect), the address is no address, or anything else.
 */
type ConnectRefusal = 'auth' | 'unreachable' | 'timeout' | 'redirected' | 'address' | 'failed';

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

/**
 * The row that makes a connection of a protocol: the address and the key typed (write-only: the key lives here only until the check), and
 * «Перевірити», which is ONE `settings.set` with `connect` — the studio asks the service for its models first and stores the connection
 * only when it answers. A connection that was made opens its page (`open` gets its id); a refusal stays on the row until the next typing.
 */
export function useConnectForm(open: (id: string) => void) {
  const { client } = useStudioApi();
  const settings = useSettings();
  const address = ref('');
  const key = ref('');
  const shown = ref(false);
  const checking = ref(false);
  const refusal = ref<ConnectRefusal | null>(null);

  /** Whether both fields hold something to send. */
  const ready = computed(() => address.value.trim() !== '' && key.value.trim() !== '');

  /** Asks the service and, when it answers, stores the connection and opens its page. */
  async function check(type: RemoteProtocolId): Promise<void> {
    if (checking.value || !ready.value) {
      return;
    }
    if (!ConnectionAddressSchema.safeParse(address.value).success) {
      refusal.value = 'address';
      return;
    }
    checking.value = true;
    refusal.value = null;
    const before = new Set(settings.data.value?.cloud?.connections.map((one) => one.id));
    try {
      const answer = await client.settings.set({
        cloud: { connect: { type, address: address.value, key: key.value.trim() } },
      });
      address.value = '';
      key.value = '';
      shown.value = false;
      const made = answer.cloud?.connections.find((one) => !before.has(one.id));
      if (made !== undefined) {
        open(made.id);
      }
    } catch (error) {
      refusal.value = refusalOf(error);
    } finally {
      checking.value = false;
    }
  }

  return {
    address,
    key,
    shown,
    checking,
    refusal,
    ready,
    check,
    /** A typed edit takes the refusal away. */
    edit: (): void => {
      refusal.value = null;
    },
  };
}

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
