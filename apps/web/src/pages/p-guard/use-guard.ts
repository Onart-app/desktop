import { useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { useAccessApi } from '../../shared/api/index.ts';
import { guardTarget } from '../../shared/lib/index.ts';
import { refusalLine } from './guard-words.ts';

/**
 * The guard page's state: whether the form shows, the password, the line under the field and the actions.
 * On mount it asks the studio whether this device is held at all (`GET /access/status`): not held (the PC itself, a device
 * with a session, no password set) goes straight on to where it was heading; held, or the studio silent, shows the form.
 * A right password goes on to the `to` of the address (the page the person was heading for) and makes every query fetch
 * again, since those that ran before it were refused. A wrong one says so; after many tries the studio asks the device to
 * wait, and the line counts the seconds down while the button rests.
 */
export function useGuard() {
  const access = useAccessApi();
  const router = useRouter();
  const route = useRoute();
  const queryClient = useQueryClient();

  const shown = ref(false);
  const password = ref('');
  const busy = ref(false);
  const refused = ref<Parameters<typeof refusalLine>[0] | null>(null);
  const waiting = ref(0);
  let timer: ReturnType<typeof setInterval> | undefined;

  /** Goes where the person was heading and has every query ask again. */
  async function proceed(): Promise<void> {
    await router.replace(guardTarget(route.query.to));
    void queryClient.invalidateQueries();
  }

  function stopTicking(): void {
    clearInterval(timer);
    timer = undefined;
  }

  function startWait(seconds: number): void {
    stopTicking();
    waiting.value = seconds;
    timer = setInterval(() => {
      waiting.value -= 1;
      if (waiting.value <= 0) {
        stopTicking();
        waiting.value = 0;
        refused.value = null;
      }
    }, 1000);
  }

  onMounted(async () => {
    const status = await access.status();
    if (status?.locked === false) {
      await proceed();
      return;
    }
    shown.value = true;
  });
  onBeforeUnmount(stopTicking);

  /** Sends the password; a typed edit takes the refusal under the field away. */
  async function submit(): Promise<void> {
    if (busy.value || waiting.value > 0 || password.value === '') {
      return;
    }
    busy.value = true;
    refused.value = null;
    try {
      const outcome = await access.unlock(password.value);
      if (outcome.ok) {
        await proceed();
        return;
      }
      refused.value = outcome;
      if (outcome.reason === 'wait') {
        startWait(outcome.retryAfterSec);
      } else {
        password.value = '';
      }
    } finally {
      busy.value = false;
    }
  }

  function edit(): void {
    if (refused.value !== null && refused.value.reason !== 'wait') {
      refused.value = null;
    }
  }

  return {
    shown,
    password,
    busy,
    waiting,
    /** The one line under the field: empty when there is nothing to say. */
    line: computed(() => (refused.value === null ? '' : refusalLine(refused.value, waiting.value))),
    canSubmit: computed(() => password.value !== '' && waiting.value === 0),
    submit,
    edit,
  };
}
