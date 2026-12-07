import { watch } from 'vue';
import { useRoute } from 'vue-router';

import { authorLabel, useNoteSignal } from '../entities/frame/index.ts';
import { w } from '../shared/i18n/index.ts';
import { showToast } from '../shared/ui/index.ts';
import { useGalleryView } from '../widgets/c-gallery/index.ts';

/**
 * What the app does about an agent's note by itself (the app root calls it once): a note arrives (`onart post`)
 * while the project it is about is on screen and the gallery cannot show it (it is flat, where notes are hidden, or the
 * author filter is «Мої»), so the toast «Claude залишив нотатку · Показати» turns grouping on (the notes stand under
 * their groups), sets the filter from «Мої» to «Усі» and scrolls to the note with a short pulse (`view.revealNote`,
 * which the gallery answers once the note is in the flow). With the note already on screen it appears by itself, and a
 * note about another project says nothing here.
 */
export function useNotesWatch(): void {
  const route = useRoute();
  const signal = useNoteSignal();
  const view = useGalleryView();
  watch(
    () => signal.seq,
    () => {
      const note = signal.latest;
      const onScreen = route.name === 'project' && route.params.projectId === note?.projectId;
      // notes show in the grouped gallery under «Усі» or «Claude»; «Мої» hides them even there
      if (note === null || !onScreen || (view.grouped && view.author !== 'user')) {
        return;
      }
      showToast({
        text: w().web.app.noteLeft(authorLabel(note.author).name),
        action: {
          label: w().common.show,
          run: () => {
            // the agent's remark must be there to find: «Мої» would hide it, and grouping is what shows notes
            if (view.author === 'user') {
              view.author = 'all';
            }
            view.grouped = true;
            view.revealNote = note.id;
          },
        },
      });
    },
  );
}
