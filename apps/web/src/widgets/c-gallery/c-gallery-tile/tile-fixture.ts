import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import { PROJECT_SCOPE } from '../../../entities/project/index.ts';
import CGalleryTile from './index.vue';

import type { FrameEntry } from '../sections.ts';

/** A finished frame's gallery entry with nothing set (no vote, no comment, no mark), a 100 × 200 picture; `overrides` set what a test is about. */
export const entryOf = (overrides: Partial<FrameEntry> = {}): FrameEntry => ({
  kind: 'frame',
  key: 'all:frm_0000000001',
  id: 'frm_0000000001',
  cardId: 'frm_0000000001',
  versions: 1,
  width: 100,
  height: 200,
  comment: null,
  agent: false,
  agentHint: '',
  imported: false,
  uploaded: false,
  badge: null,
  model: null,
  hasParams: true,
  transparent: false,
  ...overrides,
});

/** Mounts one tile (a 100 × 200 box on the PC, nothing selected) with `extra` props, in the project scope of the user or, with `anonymous`, of the anonymous session. */
export const tile = (entry: FrameEntry, extra: Record<string, unknown> = {}, anonymous = false) =>
  mount(CGalleryTile, {
    props: {
      entry,
      width: 100,
      height: 200,
      ratio: 1,
      selected: false,
      tabStop: false,
      touch: false,
      crowd: false,
      ...extra,
    },
    global: {
      provide: {
        [PROJECT_SCOPE as symbol]: {
          project: ref(null),
          projectId: ref(null),
          threadId: ref(null),
          favorites: ref(false),
          anonymous: ref(anonymous),
        },
      },
    },
    attachTo: document.body,
  });
