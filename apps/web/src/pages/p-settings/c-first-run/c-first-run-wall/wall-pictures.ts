import { shallowRef, watch } from 'vue';

import { WALLS, wallUrl } from '../../../../shared/assets/index.ts';

import type { Ref } from 'vue';

/** Makes the wallpaper at an index ready to draw: its address, once the browser has it decoded. */
export type WallLoader = (index: number) => Promise<string>;

/** The studio's own wallpapers: decoded before they are shown, so none pops in half drawn. */
export const loadWall: WallLoader = async (index) => {
  const url = wallUrl(index);
  const image = new Image();
  image.src = url;
  await image.decode();
  return url;
};

/** The wallpapers' count: what the cover turns through. */
export const WALL_COUNT = WALLS.length;

/**
 * The wallpapers ready to draw (their addresses by index): each of `wanted` is made ready once and kept. A wallpaper that fails to decode
 * stays absent: the page keeps its loading look.
 */
export function useWallPictures(
  wanted: Readonly<Ref<readonly number[]>>,
  load: WallLoader,
): Readonly<Ref<ReadonlyMap<number, string>>> {
  const ready = shallowRef<ReadonlyMap<number, string>>(new Map());
  const asked = new Set<number>();
  watch(
    wanted,
    (indices) => {
      for (const index of indices) {
        if (asked.has(index)) {
          continue;
        }
        asked.add(index);
        load(index)
          .then((url) => {
            ready.value = new Map([...ready.value, [index, url]]);
          })
          .catch(() => {
            // a wallpaper that cannot be decoded stays out: the page keeps its loading look and nothing else is lost
          });
      }
    },
    { immediate: true },
  );
  return ready;
}
