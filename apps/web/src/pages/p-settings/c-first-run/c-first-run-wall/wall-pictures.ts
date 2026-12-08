import { onBeforeUnmount, shallowRef, watch } from 'vue';

import { WALLS, wallUrl } from '../../../../shared/assets/index.ts';
import { decodeImage, softPicture } from '../../../../shared/lib/index.ts';

import type { Ref } from 'vue';

import type { SoftOptions } from '../../../../shared/lib/index.ts';

/** One wallpaper ready to draw: its own address for the O, and the blurred, dimmed copy the page lies on. */
export interface WallPicture {
  readonly sharp: string;
  readonly soft: string;
  /** Lets the copy go. */
  readonly release: () => void;
}

/** Makes the wallpaper at an index ready for a page softened as `options` say. */
export type WallLoader = (index: number, options: SoftOptions) => Promise<WallPicture>;

/** The studio's own wallpapers: decoded, then blurred once. */
export const loadWall: WallLoader = async (index, options) => {
  const sharp = wallUrl(index);
  const soft = await softPicture(await decodeImage(sharp), options);
  return {
    sharp,
    soft,
    release: () => {
      URL.revokeObjectURL(soft);
    },
  };
};

/** The wallpapers' count: what the timeline turns through. */
export const WALL_COUNT = WALLS.length;

/**
 * The wallpapers ready to draw: those at `wanted` (the standing one, the one growing and the next), each made once for the page's
 * softness `soft` and kept until it is no longer wanted. A change of softness (the page resized) makes them again, the old ones standing
 * until the new are ready, so the page never blinks. A wallpaper that fails to decode stays absent: the page keeps its loading look.
 */
export function useWallPictures(
  wanted: Readonly<Ref<readonly number[]>>,
  soft: Readonly<Ref<SoftOptions | null>>,
  load: WallLoader,
): Readonly<Ref<ReadonlyMap<number, WallPicture>>> {
  const ready = shallowRef<ReadonlyMap<number, WallPicture>>(new Map());
  const held = new Map<number, { key: string; picture: WallPicture }>();
  const pending = new Set<string>();
  let gone = false;

  const keyOf = (options: SoftOptions): string =>
    [options.width, options.height, options.blur, options.dim].join('/');
  const publish = (): void => {
    ready.value = new Map([...held].map(([index, entry]) => [index, entry.picture]));
  };

  watch(
    [wanted, soft],
    ([indices, options]) => {
      if (options === null) {
        return;
      }
      const key = keyOf(options);
      let changed = false;
      for (const [index, entry] of held) {
        if (!indices.includes(index)) {
          entry.picture.release();
          held.delete(index);
          changed = true;
        }
      }
      if (changed) {
        publish();
      }
      for (const index of indices) {
        const slot = `${String(index)}/${key}`;
        if (held.get(index)?.key === key || pending.has(slot)) {
          continue;
        }
        pending.add(slot);
        load(index, options)
          .then((picture) => {
            const current = soft.value;
            if (
              gone ||
              !wanted.value.includes(index) ||
              current === null ||
              keyOf(current) !== key
            ) {
              picture.release();
              return;
            }
            held.get(index)?.picture.release();
            held.set(index, { key, picture });
            publish();
          })
          .catch(() => {
            // a wallpaper that cannot be decoded stays out: the page keeps its loading look and nothing else is lost
          })
          .finally(() => pending.delete(slot));
      }
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    gone = true;
    for (const entry of held.values()) {
      entry.picture.release();
    }
    held.clear();
  });
  return ready;
}
