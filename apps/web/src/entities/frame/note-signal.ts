import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';

import type { Author, ProjectId, Turn, TurnId } from '@onart/contracts';

/** The note that just arrived: enough to decide whether the user should be told. */
interface ArrivedNote {
  id: TurnId;
  projectId: ProjectId;
  author: Author;
}

/**
 * The newest note an agent left (`onart post`), as the event stream brings it. The events table writes
 * it (`app/event-cache.ts`) and `app/notes-watch.ts` reads it to offer «Claude залишив нотатку · Показати»;
 * `seq` counts the notes seen this session, so two notes in a row are two changes even when their ids repeat.
 * UI state only: the notes themselves are `turns.list`.
 */
export const useNoteSignal = defineStore('note-signal', () => {
  const seq = ref(0);
  const latest = shallowRef<ArrivedNote | null>(null);

  /** Takes one `turn.created` in; only a note by an agent counts (the user's own notes need no toast). */
  function note(turn: Turn): void {
    if (turn.kind === 'note' && turn.author !== 'user') {
      latest.value = { id: turn.id, projectId: turn.projectId, author: turn.author };
      seq.value += 1;
    }
  }

  return { seq, latest, note };
});
