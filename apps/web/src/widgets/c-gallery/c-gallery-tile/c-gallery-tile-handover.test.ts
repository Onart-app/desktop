import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { dropLivePicture, heldLivePicture, holdLivePicture } from '../live-handover.ts';
import CGalleryTile from './index.vue';

import type { FrameEntry } from '../sections.ts';
import type { JobId } from '@onart/contracts';

const JOB = 'job_0000000001' as JobId;
const revoke = vi.fn();

beforeEach(() => {
  setActivePinia(createPinia());
  revoke.mockClear();
  URL.revokeObjectURL = revoke;
});
afterEach(() => {
  dropLivePicture(JOB);
  document.body.replaceChildren();
});

const entry: FrameEntry = {
  kind: 'frame',
  key: 'all:frm_0000000001',
  id: 'frm_0000000001',
  cardId: 'frm_0000000001',
  jobId: JOB,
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
};

const tile = () =>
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
    },
    attachTo: document.body,
  });

describe('the finished frame’s tile after its job', () => {
  it('keeps the job’s last live picture over its own until that has loaded, then lets it go', async () => {
    holdLivePicture(JOB, 'blob:last');
    const wrapper = tile();
    expect(wrapper.get('[data-testid="tile-handover"]').attributes('src')).toBe('blob:last');

    await wrapper.get('img.c-gallery-tile__image').trigger('load');
    await nextTick();
    expect(wrapper.find('[data-testid="tile-handover"]').exists()).toBe(false);
    expect(heldLivePicture(JOB)).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:last');
  });

  it('takes a picture that arrives after the tile mounted, and drops it at once when its own is already drawn', async () => {
    const wrapper = tile();
    expect(wrapper.find('[data-testid="tile-handover"]').exists()).toBe(false);
    holdLivePicture(JOB, 'blob:late');
    await nextTick();
    expect(wrapper.find('[data-testid="tile-handover"]').exists()).toBe(true);

    const own = wrapper.get('img.c-gallery-tile__image').element as HTMLImageElement;
    Object.defineProperty(own, 'complete', { value: true });
    Object.defineProperty(own, 'naturalWidth', { value: 100 });
    holdLivePicture(JOB, 'blob:later');
    await nextTick();
    await nextTick();
    expect(wrapper.find('[data-testid="tile-handover"]').exists()).toBe(false);
  });

  it('lets the live picture go when its own picture fails, so no stale picture stands for the frame', async () => {
    holdLivePicture(JOB, 'blob:last');
    const wrapper = tile();

    await wrapper.get('img.c-gallery-tile__image').trigger('error');
    expect(wrapper.find('[data-testid="tile-handover"]').exists()).toBe(false);
    expect(heldLivePicture(JOB)).toBeNull();
  });
});

describe('the kept pictures', () => {
  it('are bounded: the oldest job’s picture is revoked when too many wait', () => {
    const job = (i: number): JobId => `job_${String(i).padStart(10, '0')}`;
    for (let i = 0; i < 20; i += 1) {
      holdLivePicture(job(i), `blob:${String(i)}`);
    }
    expect(heldLivePicture(job(0))).toBeNull();
    expect(revoke).toHaveBeenCalledWith('blob:0');
    expect(heldLivePicture(job(19))).toBe('blob:19');
    for (let i = 0; i < 20; i += 1) {
      dropLivePicture(job(i));
    }
  });
});
