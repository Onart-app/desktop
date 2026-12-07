import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * The event stream's state: `connecting` before the first answer, `live` while it flows,
 * `reconnecting` after a drop, `stopped` once the app closed it.
 */
type StreamState = 'connecting' | 'live' | 'reconnecting' | 'stopped';

/** UI state of the event stream (Pinia holds UI state, TanStack Query server state). */
export const useConnectionStore = defineStore('connection', () => {
  const state = ref<StreamState>('connecting');
  const lastEventId = ref<number | null>(null);
  /** How many calls found the backend gone; a change makes the stream look again, so the state says what the calls found. */
  const unanswered = ref(0);
  return { state, lastEventId, unanswered };
});
