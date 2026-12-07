import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { ref } from 'vue';

import { useFrameStore } from '../../entities/frame/index.ts';
import { PROJECT_SCOPE } from '../../entities/project/index.ts';
import { createStudioQueries, provideStudioApi } from '../../shared/api/index.ts';
import CPreview from './index.vue';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';

import type { FrameIntent } from '../../entities/frame/index.ts';
import type { ProjectScope } from '../../entities/project/index.ts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { MaskSurfaces } from '../../shared/ui/index.ts';
import type { CollectionId, FrameId } from '@onart/contracts';

/** What `mountPreview` gives a test. */
export interface MountedPreview {
  wrapper: ReturnType<typeof mount<typeof CPreview>>;
  /** The gallery's frame store the widget reads. */
  store: ReturnType<typeof useFrameStore>;
  /** The intents sent to the parameters panel, in order. */
  intents: FrameIntent[];
  /** The query cache of the mount: a test stands in for the event stream by asking it to read again. */
  queryClient: QueryClient;
}

/** What a test may ask of `mountPreview` besides the frames. */
export interface MountOptions {
  againstId?: FrameId | null;
  collection?: CollectionId | null;
  surfaces?: MaskSurfaces;
  /** Parts of the page's scope to replace (the anonymous session, the project a frame goes to). */
  scope?: Partial<ProjectScope>;
}

/**
 * Mounts the preview on `frameId` over `client`, with the gallery showing `order`; `againstId` makes it the comparison of the two,
 * `collection` the view of that collection the viewer was opened from, `surfaces` the fakes the area mode's mask layer draws on (happy-dom has no canvas).
 */
export function mountPreview(
  client: StudioClient,
  frameId: FrameId | null,
  order: readonly FrameId[],
  { againstId = null, collection = null, surfaces, scope }: MountOptions = {},
): MountedPreview {
  const pinia = createPinia();
  setActivePinia(pinia);
  const store = useFrameStore();
  store.setOrder(order);
  const intents: FrameIntent[] = [];
  store.onIntent((intent) => intents.push(intent));
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
  });
  const orpc = createStudioQueries(client);
  const wrapper = mount(CPreview, {
    props: { frameId, againstId, surfaces },
    attachTo: document.body,
    global: {
      // the studio page's scope (the one page that mounts the viewer): its workspace is what «Відновити» lists
      provide: {
        [PROJECT_SCOPE as symbol]: {
          project: ref(null),
          projectId: ref(null),
          threadId: ref(null),
          favorites: ref(false),
          collection: ref(collection),
          workspaceId: ref(MAIN_WORKSPACE_ID),
          ...scope,
        },
      },
      plugins: [
        pinia,
        [VueQueryPlugin, { queryClient }],
        (app) => {
          provideStudioApi(app, { client, orpc });
        },
      ],
    },
  });
  return { wrapper, store, intents, queryClient };
}
