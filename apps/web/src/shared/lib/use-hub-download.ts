import { ref } from 'vue';

import { useStaleRefusal } from './stale-refusal.ts';

/** What a hub catalog says to `useHubDownload`: its refusal words and what to refetch when the studio says its lists changed. */
export interface HubDownloadWords {
  /** The fact line of a refusal (`refusalOf` of the catalog's entity). */
  refusalOf: (error: unknown) => string;
  /** Refetches the catalog's lists and the page's detail. */
  refresh: () => void;
}

/**
 * The shape of «Завантажити» / «Встановити» in every hub catalog: one request at a time (`sending`, which the page's «Встановити» shows as waiting and which
 * drops a second press until the first is answered), the last refusal as one fact line (`refusal`, cleared by the next press and when the window comes back),
 * and a refusal that refetches the lists, because it says they changed. `run` takes the catalog's call. Call it in `setup`.
 */
export function useHubDownload(words: HubDownloadWords) {
  const refusal = useStaleRefusal<string>();
  const sending = ref(false);

  async function run(call: () => Promise<void>): Promise<void> {
    if (sending.value) {
      return;
    }
    sending.value = true;
    refusal.value = null;
    try {
      await call();
    } catch (error) {
      refusal.value = words.refusalOf(error);
      words.refresh();
    } finally {
      sending.value = false;
    }
  }

  return { refusal, sending, run };
}
