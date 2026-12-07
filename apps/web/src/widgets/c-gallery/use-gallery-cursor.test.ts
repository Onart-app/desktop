import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { ref } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { fakeId } from '../../testing/fake-gallery.ts';
import { useGalleryCursor } from './use-gallery-cursor.ts';

import type { FrameId } from '@onart/contracts';
import type { TileSpot } from './layout.ts';
import type { FrameEntry, GalleryEntry, GallerySection } from './sections.ts';

const ids = [1, 2, 3].map((n) => fakeId('frm', n) as FrameId);
const [a, b, c] = ids as [FrameId, FrameId, FrameId];

const entryOf = (id: FrameId): FrameEntry =>
  ({ kind: 'frame', key: `all:${id}`, id, cardId: id }) as FrameEntry;

/** The cursor over one section of three frames, with a reveal that records where it was sent. */
function build(touch = false) {
  const section: GallerySection = { key: 'all', entries: ids.map(entryOf), notes: [] };
  const sections = ref<readonly GallerySection[]>([section]);
  const revealed: { key: string; focus: boolean | undefined }[] = [];
  const spotWhere = (
    wanted: (entry: FrameEntry) => boolean,
  ): TileSpot<GalleryEntry> | undefined => {
    const item = section.entries.find(
      (entry): entry is FrameEntry => entry.kind === 'frame' && wanted(entry),
    );
    return item === undefined
      ? undefined
      : ({
          row: {},
          place: { key: item.key, item, left: 0, width: 1 },
        } as unknown as TileSpot<GalleryEntry>);
  };
  const cursor = useGalleryCursor({
    sections,
    flow: ref({ blocks: [], height: 0 }),
    reveal: (spot, focus) => {
      revealed.push({ key: spot.place.key, focus });
    },
    spotWhere,
    touch: ref(touch),
  });
  return { cursor, revealed };
}

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the gallery’s cursor after a delete', () => {
  it('goes on from the frame that took the deleted one’s place, without taking the focus', () => {
    const store = useFrameStore();
    const { cursor, revealed } = build();
    store.select([b]);

    cursor.leaveDeleted([b]);

    expect(store.selected).toEqual([c]);
    expect(cursor.cursorKey.value).toBe(`all:${c}`);
    expect(revealed).toEqual([{ key: `all:${c}`, focus: false }]);
  });

  it('falls back to the previous frame when the last one went', () => {
    const store = useFrameStore();
    const { cursor } = build();
    store.select([c]);

    cursor.leaveDeleted([c]);

    expect(store.selected).toEqual([b]);
    expect(cursor.cursorKey.value).toBe(`all:${b}`);
  });

  it('leaves the selection and the cursor alone when frames outside it went, or a finger drives', () => {
    const store = useFrameStore();
    const { cursor } = build();
    store.select([a, b]);
    cursor.leaveDeleted([b]);
    expect(store.selected).toEqual([a, b]);

    const touched = build(true);
    store.select([b]);
    touched.cursor.leaveDeleted([b]);
    expect(store.selected).toEqual([b]);
    expect(touched.cursor.cursorKey.value).toBeNull();
  });
});
