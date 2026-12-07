import { defineStore } from 'pinia';
import { ref } from 'vue';

/**
 * The contact sheet the viewer shows over the gallery, after «Контактний аркуш»: a blob URL of the sheet's bytes (the studio keeps no
 * file) or null. `CSheetViewer` draws it. UI state only: the URL is revoked when the viewer closes or another sheet replaces it.
 */
export const useSheetView = defineStore('sheet-view', () => {
  const picture = ref<string | null>(null);

  /** Closes the viewer and lets the browser drop the sheet's bytes. */
  function hide(): void {
    if (picture.value !== null) {
      URL.revokeObjectURL(picture.value);
    }
    picture.value = null;
  }

  /** Opens the viewer on `sheet`, a PNG. */
  function show(sheet: Blob): void {
    hide();
    picture.value = URL.createObjectURL(sheet);
  }

  return { picture, show, hide };
});
