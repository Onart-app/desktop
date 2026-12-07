/**
 * The answer to a synchronous bridge call (`ipcRenderer.sendSync`). The renderer is blocked until `event.returnValue` is set, so a
 * caller that cannot be read (a frame gone after a navigation) or a handler that throws must still answer, or the window hangs
 * white at load. A failure answers `null`, which the page reads as «no answer» and falls back to its own storage.
 */

/** Computes the answer with `compute`; a throw is reported to `onError` and answers `null`. */
export const syncAnswer = (compute: () => unknown, onError: (error: unknown) => void): unknown => {
  try {
    return compute();
  } catch (error) {
    try {
      onError(error);
    } catch {
      // A failing report never keeps the answer back.
    }
    return null;
  }
};
