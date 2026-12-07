import { nextTick, ref, watch } from 'vue';

import type { Ref, WatchSource } from 'vue';

/** The longest a glide is waited for, in ms: a tile that unmounts mid-glide never reports its end. */
const GLIDE_WAIT_MS = 600;

/** A tile's box on the screen. */
interface Corner {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The box of every drawn tile, by its key. */
function corners(root: HTMLElement): Map<string, Corner> {
  const found = new Map<string, Corner>();
  for (const tile of root.querySelectorAll<HTMLElement>('[data-tile-key]')) {
    const { left, top, width, height } = tile.getBoundingClientRect();
    found.set(tile.dataset.tileKey ?? '', { left, top, width, height });
  }
  return found;
}

/** Whether a box is where it was, to the pixel: a tile that stands still is not played. */
function same(old: Corner, box: Corner): boolean {
  return (
    Math.abs(old.left - box.left) <= 1 &&
    Math.abs(old.top - box.top) <= 1 &&
    Math.abs(old.width - box.width) <= 1 &&
    Math.abs(old.height - box.height) <= 1
  );
}

/** Takes the inline glide off a tile. */
function resetGlide(tile: HTMLElement): void {
  tile.style.translate = '';
  tile.style.scale = '';
  tile.style.transformOrigin = '';
}

/** Sets each of `tiles` whose box differs from its box in `first` back at that box (a `translate` and a `scale` from its top-left corner); returns those tiles. */
function setBack(tiles: readonly HTMLElement[], first: Map<string, Corner>): HTMLElement[] {
  return tiles.filter((tile) => {
    const old = first.get(tile.dataset.tileKey ?? '');
    const { left, top, width, height } = tile.getBoundingClientRect();
    if (old === undefined || same(old, { left, top, width, height })) {
      return false;
    }
    tile.style.translate = `${String(old.left - left)}px ${String(old.top - top)}px`;
    tile.style.transformOrigin = '0 0';
    tile.style.scale = `${String(old.width / width)} ${String(old.height / height)}`;
    return true;
  });
}

/** What `useFlip` gives the gallery. */
export interface Flip {
  /**
   * Runs `change` (which moves the tiles: a new place for the carried block) and lets the tiles that were drawn glide from where
   * they stood to where the new layout puts them (FLIP: first, last, invert, play). A tile that was not drawn before (off screen)
   * appears in place. Under reduced motion nothing glides.
   */
  animate: (change: () => void) => void;
  /** Tiles are gliding: the gallery's style lets `translate` and `scale` transition meanwhile (and only then, so a resize or a scroll never glides). */
  gliding: Readonly<Ref<boolean>>;
}

/**
 * The FLIP of the gallery's tiles: the corners of the tiles in `root` are read just before the DOM follows a
 * change of `layout` that `animate` armed, and read again right after; each tile that moved or changed size is set back at its old box with
 * an inline `translate` and `scale` (from its top-left corner) and let go, and the gallery's `gliding` style transitions it to its new one.
 */
export function useFlip(root: Readonly<Ref<HTMLElement | null>>, layout: WatchSource): Flip {
  const gliding = ref(false);
  let armed = false;
  let before: Map<string, Corner> | null = null;
  let timer = 0;

  watch(
    layout,
    () => {
      if (armed && root.value !== null) {
        before = corners(root.value);
      }
    },
    { flush: 'pre' },
  );

  /**
   * Sets every tile that moved or changed size back at its old box, then lets it go. A glide still under way stops first: the tiles stand in
   * their own boxes to be measured (`first` has where the eye saw them), so a tile changing course never jumps.
   */
  function play(first: Map<string, Corner>, host: HTMLElement): void {
    const tiles = [...host.querySelectorAll<HTMLElement>('[data-tile-key]')];
    for (const tile of tiles) {
      tile.style.transition = 'none';
      resetGlide(tile);
    }
    const moved = setBack(tiles, first);
    // the inverted corners take effect (without a transition) before the tiles are let go
    host.getBoundingClientRect();
    void nextTick(() => {
      for (const tile of tiles) {
        tile.style.transition = '';
      }
      for (const tile of moved) {
        tile.style.translate = '0px 0px';
        tile.style.scale = '1 1';
      }
    });
    if (moved.length === 0) {
      return;
    }
    gliding.value = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      gliding.value = false;
      for (const tile of moved) {
        resetGlide(tile);
      }
    }, GLIDE_WAIT_MS);
  }

  watch(
    layout,
    () => {
      const first = before;
      before = null;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (armed && first !== null && root.value !== null && !reduced) {
        play(first, root.value);
      }
    },
    { flush: 'post' },
  );

  function animate(change: () => void): void {
    change();
    armed = true;
    // the DOM has followed by the time the tick ends
    void nextTick(() => {
      armed = false;
    });
  }

  return { animate, gliding };
}
