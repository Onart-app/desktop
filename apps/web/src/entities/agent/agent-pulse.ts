import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { AgentCall } from '@onart/contracts';

/** A call that ended longer ago than this is a replay of the event stream after a reconnect, not an agent at work now, ms. */
const RECENT_MS = 10_000;

/**
 * The count of agent commands this session has heard, which the top bar's mark shows as a `>_` in its O. The events table writes it
 * (`app/event-cache.ts`) from `agent.call`: a call row is announced again when its outcome or its turn arrives, so only a row newer
 * than any heard before counts, and only one that ended a moment ago: the calls missed while the event stream was down replay on its
 * return and flash nothing. Zero until the first command: nothing is armed at load. UI state only: the calls are `agent.calls`.
 */
export const useAgentPulse = defineStore('agent-pulse', () => {
  const seq = ref(0);
  let newest = 0;

  /** Takes one `agent.call` in; a row heard before changes nothing, and a row that ended long ago still moves the newest on but does not flash. */
  function note(call: AgentCall): void {
    if (call.seq <= newest) {
      return;
    }
    newest = call.seq;
    if (Date.now() - Date.parse(call.endedAt) <= RECENT_MS) {
      seq.value += 1;
    }
  }

  return { seq, note };
});
