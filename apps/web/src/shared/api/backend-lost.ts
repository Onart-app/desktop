import { computed } from 'vue';

import { useConnectionStore } from './connection-store.ts';

import type { ComputedRef } from 'vue';

/** Whether the backend does not answer right now (the event stream dropped and is trying to come back): the one reading every door asks. */
export function backendLost(): boolean {
  return useConnectionStore().state === 'reconnecting';
}

/** A call found the backend gone: the event stream looks again at once, and says `reconnecting` until the studio answers (the button of a send then waits for it). */
export function noteUnanswered(): void {
  useConnectionStore().unanswered += 1;
}

/** {@link backendLost} as a reactive value for a component or a composable. */
export function useBackendLost(): ComputedRef<boolean> {
  const connection = useConnectionStore();
  return computed(() => connection.state === 'reconnecting');
}
