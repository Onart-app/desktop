import { watch } from 'vue';

import { useStudioApi } from '../shared/api/index.ts';
import { useGalleryStatus } from '../entities/gallery-move/index.ts';
import { w } from '../shared/i18n/index.ts';
import { notify } from '../shared/lib/index.ts';
import { showToast } from '../shared/ui/index.ts';

/**
 * What the app does about the gallery move by itself (the app root calls it once): a move that ends is a row in
 * «Сповіщення» («Галерею перенесено», or «Перенесення не вдалося» as a failure) and a toast, whether or not the «Теки» section is on
 * screen (the section itself keeps no summary: a done move is only the new path); the toast of a done move holds «Скасувати», which
 * moves the projects back. Only a change from `moving` counts, so opening the app after a move that ended says nothing.
 */
export function useGalleryWatch(): void {
  const { client } = useStudioApi();
  const status = useGalleryStatus();
  watch(
    () => status.data.value?.state,
    (state, before) => {
      const now = status.data.value;
      if (before !== 'moving' || (now?.state !== 'done' && now?.state !== 'failed')) {
        return;
      }
      if (now.state === 'failed') {
        const text = w().web.app.galleryMoveFailed;
        notify({ text, tone: 'failed' });
        showToast({ text });
        return;
      }
      const text = w().web.app.galleryMoved;
      notify({ text, tone: 'notice' });
      const back = { from: now.to, to: now.from };
      showToast({
        text,
        action: {
          label: w().common.undo,
          run: () => {
            client.gallery.move(back).catch(() => {
              showToast({ text: w().web.app.galleryMoveFailed, failed: true });
            });
          },
        },
      });
    },
  );
}
