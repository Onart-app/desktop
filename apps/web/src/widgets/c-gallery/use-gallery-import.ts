import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { openPicker, useFrameImport } from '../../features/frame-import/index.ts';
import { imageFilesOf } from '../../shared/lib/index.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';
import type { ImportHow } from '../../features/frame-import/index.ts';
import type { Flow, TileSpot } from './layout.ts';
import type { FrameEntry, GalleryEntry } from './sections.ts';

/** How long a freshly imported frame is waited for before the gallery stops looking for it to scroll to, in ms. */
const REVEAL_WAIT_MS = 5000;

/** What `useGalleryImport` needs from the gallery. */
export interface GalleryImportDeps {
  flow: Readonly<Ref<Flow<GalleryEntry, unknown, unknown>>>;
  /** The row and box of the first finished frame that `wanted` picks, or undefined while it is not in the flow. */
  spotWhere: (wanted: (entry: FrameEntry) => boolean) => TileSpot<GalleryEntry> | undefined;
  /** Scrolls the row of a tile into view without focusing it. */
  reveal: (spot: TileSpot<GalleryEntry>, focus: false) => void;
  /** Whether a key press or a paste is for something else: a field, a menu, a dialog. */
  keyIsElsewhere: (event: Event, target: Element | null) => boolean;
}

/**
 * Pictures of one's own join the open project: the add door's file dialog, a drop on the gallery and Ctrl+V. After an import
 * the gallery scrolls to the first frame it added, or selects the ones that were already there. Call it in `setup`.
 */
export function useGalleryImport({ flow, spotWhere, reveal, keyIsElsewhere }: GalleryImportDeps) {
  const store = useFrameStore();
  const { importFiles, busy: importing } = useFrameImport();

  /** The frames an import just added (or found already there), waited for in the flow to scroll to the first. */
  const revealIds = ref<readonly FrameId[]>([]);
  let revealTimer = 0;

  // the new frame arrives as an event, maybe after the answer of the call: scroll to it (the selection stays) once it is in the flow
  watch(
    [revealIds, flow],
    () => {
      const id = revealIds.value[0];
      const spot = id === undefined ? undefined : spotWhere((entry) => entry.id === id);
      if (spot !== undefined) {
        revealIds.value = [];
        reveal(spot, false);
      }
    },
    { flush: 'post' },
  );

  /** Imports `files` and then shows the result: scrolls to the first added frame, or selects the ones that were already there. */
  async function addFiles(files: readonly File[], how: ImportHow): Promise<void> {
    const outcome = await importFiles(files, how);
    const wanted = outcome.added.length > 0 ? outcome.added : outcome.existing;
    if (outcome.added.length === 0 && outcome.existing.length > 0) {
      store.select(outcome.existing);
    }
    if (wanted.length > 0) {
      clearTimeout(revealTimer);
      revealIds.value = wanted;
      revealTimer = window.setTimeout(() => {
        revealIds.value = [];
      }, REVEAL_WAIT_MS);
    }
  }

  /** The add door: the system file dialog. Straight from the click, which the dialog needs. */
  function pickFiles(): void {
    void openPicker().then((files) => addFiles(files, 'pick'));
  }

  /** A drop of files on the gallery's overlay. */
  function onDropFiles(files: File[]): void {
    void addFiles(files, 'drop');
  }

  /**
   * Ctrl+V: the pictures on the clipboard join the open project. The `paste` event needs no clipboard permission; a
   * field, a menu or a dialog (the prompt, the preview, the settings) keeps its own paste, and a clipboard with no picture
   * (text, say) is not ours.
   */
  function onPaste(event: ClipboardEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (keyIsElsewhere(event, target)) {
      return;
    }
    const files = imageFilesOf(event.clipboardData?.files ?? null);
    if (files.length > 0) {
      event.preventDefault();
      void addFiles(files, 'paste');
    }
  }

  onMounted(() => {
    window.addEventListener('paste', onPaste);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('paste', onPaste);
    clearTimeout(revealTimer);
  });

  return { importing, pickFiles, onDropFiles };
}
