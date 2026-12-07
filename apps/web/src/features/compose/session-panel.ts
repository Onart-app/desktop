import { watch } from 'vue';

import { useAnonymousStatus } from '../../entities/workspace/index.ts';
import { useDraftStore } from './draft-store.ts';

/**
 * The session's panel lives as long as the session: folded it waits in memory, and when the session ends, by this window's hand or
 * another's, the panel goes with it (its prompt, references and values), whether it is shown or aside. Call it once, in the panel.
 */
export function useForgetEndedSession(): void {
  const status = useAnonymousStatus();
  const draft = useDraftStore();
  watch(
    () => status.data.value,
    (now, before) => {
      if (before?.active === true && before.workspaceId !== undefined && now?.active === false) {
        draft.forget(before.workspaceId);
      }
    },
  );
}
