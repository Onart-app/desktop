import { onBeforeUnmount } from 'vue';

/** The pause between the last move of a control and its commit, ms. */
const COMMIT_DELAY = 300;

/**
 * The wait of a control that commits after its last move (a slider): `schedule(key)` restarts the key's timer and `send(key)` runs
 * `COMMIT_DELAY` after the last call for it. `send` reads the draft itself and skips what equals the value in force. A key still
 * waiting when the owner unmounts is sent at once, not dropped. `pending(key)` says a move of that key is waiting: its draft must not
 * follow the value in force meanwhile. `flush(key)` sends the key now (an action that needs the value in force first) and drops its wait.
 * Call it in `setup`.
 */
export function useDelayedCommit<K>(send: (key: K) => void | Promise<void>) {
  const waiting = new Map<K, ReturnType<typeof setTimeout>>();

  function schedule(key: K): void {
    clearTimeout(waiting.get(key));
    waiting.set(
      key,
      setTimeout(() => {
        waiting.delete(key);
        void send(key);
      }, COMMIT_DELAY),
    );
  }

  const pending = (key: K): boolean => waiting.has(key);

  /** Sends `key` at once and ends its wait, so the timer does not send it again. */
  async function flush(key: K): Promise<void> {
    clearTimeout(waiting.get(key));
    waiting.delete(key);
    await send(key);
  }

  onBeforeUnmount(() => {
    for (const [key, timer] of waiting) {
      clearTimeout(timer);
      void send(key);
    }
    waiting.clear();
  });

  return { schedule, pending, flush };
}
