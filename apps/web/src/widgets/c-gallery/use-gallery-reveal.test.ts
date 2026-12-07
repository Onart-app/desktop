import { afterEach, describe, expect, it } from 'vitest';
import { ref } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { PROJECT_SCOPE } from '../../entities/project/index.ts';
import { fakePreviewStudio, A } from '../../testing/preview-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useGalleryReveal } from './use-gallery-reveal.ts';

import type { ProjectScope } from '../../entities/project/index.ts';
import type { TileSpot } from './layout.ts';
import type { FrameEntry, GalleryEntry } from './sections.ts';
import type { GalleryRevealDeps } from './use-gallery-reveal.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';

let opened: MountedHooks<unknown> | undefined;
afterEach(() => {
  opened?.unmount();
  opened = undefined;
  document.body.replaceChildren();
});

/** The gallery's reveal over one frame; `revealed` records every call `reveal` got. */
function build(touch = false) {
  const entry = { kind: 'frame', key: `all:${A}`, id: A, cardId: A } as FrameEntry;
  const spot = {
    row: {},
    place: { key: entry.key, item: entry, left: 0, width: 1 },
  } as unknown as TileSpot<GalleryEntry>;
  const revealed: (boolean | undefined)[] = [];
  const deps = {
    data: {
      loading: ref(false),
      hasNext: ref(false),
      loadingNext: ref(false),
      failed: ref(false),
      fetchNext: () => Promise.resolve(),
    },
    flow: ref({ blocks: [], height: 0 }),
    spotWhere: () => spot,
    reveal: (_spot: TileSpot<GalleryEntry>, focus?: boolean) => {
      revealed.push(focus);
    },
    showNote: () => false,
    cursorTo: () => undefined,
    touch: ref(touch),
  } as unknown as GalleryRevealDeps;
  const scope = { projectId: ref(null) } as unknown as ProjectScope;
  opened = mountHooks(
    fakePreviewStudio().client,
    () => useGalleryReveal(deps),
    (app) => {
      app.provide(PROJECT_SCOPE, scope);
    },
  );
  return { revealed, store: useFrameStore() };
}

describe('the gallery after the viewer closed on a frame', () => {
  it('brings the frame into view and focuses its tile', () => {
    const { revealed, store } = build();
    store.emit({ kind: 'show', id: A });
    expect(revealed).toEqual([true]);
  });

  it('leaves a focus that sits in a text field alone: a hand-off gave it to the prompt', () => {
    const { revealed, store } = build();
    const prompt = document.createElement('textarea');
    document.body.append(prompt);
    prompt.focus();
    store.emit({ kind: 'show', id: A });
    expect(revealed).toEqual([false]);
    expect(document.activeElement).toBe(prompt);
  });

  it('gives a finger no focus', () => {
    const { revealed, store } = build(true);
    store.emit({ kind: 'show', id: A });
    expect(revealed).toEqual([false]);
  });
});
