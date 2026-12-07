import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

import { hubImageSrcset, hubImageUrl } from './hub-image-url.ts';
import { useMediaQuery } from './media.ts';
import { PHONE_QUERY } from './phone.ts';
import { useSettingsLayer } from './settings-layer.ts';

import type { ComputedRef, Ref } from 'vue';

/** A picture of a hub card as the composable needs it (`HubImage` of the contracts fits). */
interface HubPicture {
  /** The studio's path to it: `/hub/images/<key>`. */
  thumb: string;
  /** What the picture was made from, shown as its hover. */
  prompt?: string | undefined;
  /** The studio's path to the input of a before-and-after pair (`thumb` is its result): the viewer compares the two. */
  before?: { thumb: string } | undefined;
}

/** One tile of the card's strip (`c-hub-strip`'s `HubStripImage`). */
interface StripTile {
  preview: string;
  srcset: string;
  prompt: string | undefined;
}

/** One picture of the viewer (`c-image-viewer`'s `ViewerImage`). */
interface ViewerPicture {
  src: string;
  standIn: string | undefined;
  before: string | undefined;
  label: string | undefined;
}

/** What {@link useHubPictures} gives a card. */
export interface HubPictures {
  /** The strip's tiles: the studio's 256 / 768 previews, never the pinned Hugging Face URL (the CSP allows only its own pictures). */
  strip: ComputedRef<StripTile[]>;
  /** The viewer's pictures: the bare original in the wide form, the 1600 px preview in the phone form. */
  viewer: ComputedRef<ViewerPicture[]>;
  /** The viewer's `v-model:index`, never null while it is drawn. */
  at: Ref<number>;
  /** Whether the viewer is drawn: one is open and the card still has pictures. */
  showing: ComputedRef<boolean>;
  /** The viewer's form follows the window's width (a 390 px window on this PC is a phone form). */
  narrow: Ref<boolean>;
  /** A tile's `open(index, currentSrc)`. */
  show: (index: number, currentSrc: string) => void;
  /** The viewer's `close`: `refocus` puts the focus back on its tile; the ring shows after a close by key only. */
  hide: (refocus: boolean, ring?: boolean) => Promise<void>;
}

/**
 * The picture strip and viewer of a hub card, the state a catalog's card needs: `strip` for `c-hub-strip`,
 * `viewer` / `at` / `showing` / `narrow` for `c-image-viewer` teleported into the settings page's layer (`useSettingsLayer`, whose
 * `open` makes the rest of the window `inert`), `show` and `hide`. `hide` with `refocus` waits a tick (`inert` is still on the tile
 * until the page re-renders) and focuses the tile `root` finds; the viewer also closes when the pictures change and when the card
 * goes. Call it in `setup`.
 */
export function useHubPictures(
  images: () => readonly HubPicture[],
  root: Ref<HTMLElement | null>,
): HubPictures {
  const layer = useSettingsLayer();
  const narrow = useMediaQuery(PHONE_QUERY);
  /** The index of the picture in the viewer, or null. */
  const viewing = ref<number | null>(null);
  /** The preview the tile loaded, which the viewer shows at once while the original comes. */
  const standIn = ref('');
  /** The picture the viewer opened on: the stand-in is that one's alone. */
  const openedAt = ref(-1);

  const strip = computed<StripTile[]>(() =>
    images().map((image) => ({
      preview: hubImageUrl(image.thumb, { w: 256 }),
      srcset: hubImageSrcset(image.thumb),
      prompt: image.prompt,
    })),
  );
  const keys = computed(() =>
    images()
      .map((image) => `${image.thumb}${image.before?.thumb ?? ''}`)
      .join(),
  );
  const viewer = computed<ViewerPicture[]>(() =>
    images().map((image, i) => ({
      src: hubImageUrl(image.thumb, narrow.value ? { w: 1600 } : {}),
      standIn: i === openedAt.value ? standIn.value : undefined,
      before:
        image.before === undefined
          ? undefined
          : hubImageUrl(image.before.thumb, narrow.value ? { w: 1600 } : {}),
      label: image.prompt,
    })),
  );
  const at = computed({
    get: () => viewing.value ?? 0,
    set: (index: number) => {
      viewing.value = index;
    },
  });
  const showing = computed(() => viewing.value !== null && viewer.value.length > 0);

  function show(index: number, currentSrc: string): void {
    standIn.value = currentSrc;
    openedAt.value = index;
    viewing.value = index;
    layer.open.value = true;
  }

  async function hide(refocus: boolean, ring = true): Promise<void> {
    const index = viewing.value;
    if (index === null) {
      return;
    }
    viewing.value = null;
    standIn.value = '';
    openedAt.value = -1;
    layer.open.value = false;
    if (refocus) {
      await nextTick();
      const tiles = root.value?.querySelectorAll<HTMLElement>('[data-testid="hub-strip-tile"]');
      tiles?.[index]?.focus({ focusVisible: ring });
    }
  }
  watch(keys, () => void hide(false));
  onBeforeUnmount(() => void hide(false));

  return { strip, viewer, at, showing, narrow, show, hide };
}
