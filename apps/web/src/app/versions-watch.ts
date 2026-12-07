import { w } from '../shared/i18n/index.ts';
import { watch } from 'vue';
import { useRoute } from 'vue-router';

import { useFrameStore, useVersionSignal } from '../entities/frame/index.ts';
import { showToast } from '../shared/ui/index.ts';

/** The slot of the toast: versions that follow each other replace its words in place, never a second toast. */
const TOAST_SLOT = 'new-versions';

/**
 * What the app does about the versions an edit adds to a card (the app root calls it once): a version arrives on a card that
 * already stood while a project is on screen, so the gallery shows only a bigger number on the card's tile; the toast «2 нові версії»
 * counts the run and its «Показати» opens the newest version in the viewer, whose history lists them all. The tile pulses its
 * versions chip by itself (`useVersionSignal`).
 */
export function useVersionsWatch(): void {
  const route = useRoute();
  const signal = useVersionSignal();
  const frames = useFrameStore();
  watch(
    () => signal.seq,
    () => {
      const latest = signal.latest;
      if (latest === null || route.name !== 'project') {
        return;
      }
      const count = signal.count;
      showToast({
        text: `${String(count)} ${w().web.shared.lib.plural.newVersion(count)}`,
        slot: TOAST_SLOT,
        action: {
          label: w().common.show,
          run: () => {
            frames.emit({ kind: 'open', id: latest });
          },
        },
      });
    },
  );
}
