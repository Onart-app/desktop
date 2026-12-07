import { DEFAULT_SERVER_PORT } from '@onart/contracts';
import { useMutation } from '@tanstack/vue-query';
import { computed, watch } from 'vue';

import {
  useAddress,
  useLanAskStore,
  useLanSwitch,
  useSettings,
} from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { portNote } from './network-view.ts';
import { usePassword } from './use-password.ts';
import { usePort } from './use-port.ts';

/**
 * The state and actions of the «Мережа» section: the switch's draft, the port (`use-port.ts`), the address
 * in view (`use-address.ts`) and the notes under the groups. Every commit is ONE `settings.set` with only the key that
 * changed; the view follows `settings.changed` (`app/event-cache.ts`), never the answer.
 */
export function useNetwork() {
  const { orpc } = useStudioApi();
  const settings = useSettings();
  const save = useMutation(orpc.settings.set.mutationOptions());
  // the access switch is the one the top bar's QR popover draws too (`entities/settings`)
  const lanSwitch = useLanSwitch();

  const storedPort = computed(() => settings.data.value?.network.port ?? DEFAULT_SERVER_PORT);
  const inForce = lanSwitch.inForce;
  const pinned = computed(() => inForce.value?.pinned ?? false);

  const port = usePort(storedPort, async (next) => {
    const answer = await save.mutateAsync({ network: { port: next } });
    return answer.network.port;
  });

  // the first enable asks for a password: the access turns on once it is saved
  const password = usePassword(() => lanSwitch.setLan(true));

  /** The access switch: turning it on with no password stored asks for one (the password field takes the focus) and stays off until it is saved. */
  async function askLan(next: boolean): Promise<void> {
    if (!next) {
      password.dropAsk();
    }
    await lanSwitch.askLan(next, () => {
      password.ask(true);
    });
  }

  // an access switch pressed elsewhere (the top bar's QR popover) asked for the first password: this section puts the focus in the password field
  const asked = useLanAskStore();
  watch(
    () => asked.pending,
    (pending) => {
      if (pending) {
        asked.pending = false;
        password.ask(true);
      }
    },
    { immediate: true },
  );

  return {
    settings,
    lan: lanSwitch.lan,
    setLan: askLan,
    password,
    port,
    ...useAddress(),
    /** The note beside the switch: one state. */
    lanNote: lanSwitch.note,
    /** The note under the port: a refusal, or the pending port. */
    portNote: computed(() =>
      portNote({
        configured: storedPort.value,
        inForce: inForce.value?.port ?? storedPort.value,
        pinned: pinned.value,
        refusal: port.refusal.value,
      }),
    ),
    /** Whether the process listens beyond this PC now (what works now): the address for other devices answers only then. */
    listening: computed(() => inForce.value?.lan === true),
  };
}
