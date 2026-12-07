// the tile the focus stood on when a key sent it to the prompt: Esc brings it back
let origin: HTMLElement | null = null;

/** Remembers the gallery tile that holds the focus now (none: nothing to go back to); the prompt is about to take the focus. */
export function rememberTile(): void {
  const at = document.activeElement;
  origin = at instanceof HTMLElement && at.closest('[data-tile-key]') !== null ? at : null;
}

/** Gives the focus back to the tile `rememberTile` saw, once; false when there is none or it has left the page. */
export function returnToTile(): boolean {
  const tile = origin;
  origin = null;
  if (tile?.isConnected !== true) {
    return false;
  }
  tile.focus();
  return true;
}
