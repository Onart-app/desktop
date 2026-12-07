import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { w } from '../../../../shared/i18n/index.ts';
import CQueueRow from './index.vue';

import type { RowCount, RowView } from '../queue-labels.ts';

const view = (over: Partial<RowView> = {}): RowView => ({
  key: 'trn_0000000001',
  kind: 'job',
  scope: 'next',
  jobIds: [],
  turnId: null,
  icon: null,
  authorHint: '',
  whatIcon: null,
  text: 'a fox',
  title: 'a fox',
  meta: [],
  state: '',
  detail: [],
  fold: null,
  children: [],
  bar: null,
  cancellable: true,
  cancelLabel: '',
  thumb: null,
  ...over,
});
/** A row of a generate request with 1 frame made of 4, the least total 2. */
const counted = (count: RowCount = { made: 1, total: 4, min: 2, max: 64 }): RowView =>
  view({ count });

const mountRow = (row: RowView, frozen: boolean) =>
  mount(CQueueRow, { props: { view: row, frozen, first: false } });

describe('the frames stepper in a queue row', () => {
  const less = () => `button[aria-label="${w().web.widgets.cTopBar.queue.lessFrames}"]`;
  const more = () => `button[aria-label="${w().web.widgets.cTopBar.queue.moreFrames}"]`;

  it('stands disabled while the stream is lost, and its buttons press while it is not', () => {
    const live = mountRow(counted(), false);
    expect(live.get<HTMLButtonElement>(less()).element.disabled).toBe(false);
    expect(live.get<HTMLButtonElement>(more()).element.disabled).toBe(false);

    const lost = mountRow(counted(), true);
    expect(lost.get<HTMLButtonElement>(less()).element.disabled).toBe(true);
    expect(lost.get<HTMLButtonElement>(more()).element.disabled).toBe(true);
    expect(lost.get('input').element.closest('[inert]')).not.toBeNull();
  });

  it('has − disabled where nothing can be taken off, and + at the most frames a request holds', () => {
    const none = mountRow(counted({ made: 3, total: 4, min: 4, max: 64 }), false);
    expect(none.get<HTMLButtonElement>(less()).element.disabled).toBe(true);
    const full = mountRow(counted({ made: 3, total: 64, min: 4, max: 64 }), false);
    expect(full.get<HTMLButtonElement>(more()).element.disabled).toBe(true);
  });

  it('is not drawn on a row without a count (an LLM call, a download, the other side, a post-processing run)', () => {
    expect(mountRow(view(), false).find('input').exists()).toBe(false);
  });

  it('says the new total once for a press, on a waiting row and on the «Зараз» row', async () => {
    const working: RowView = {
      ...counted(),
      scope: 'now',
      state: w().web.entities.frame.job.state.generating,
      bar: { fraction: 0.5 },
    };
    for (const row of [counted(), working]) {
      const live = mountRow(row, false);
      await live.get(more()).trigger('click');
      expect(live.emitted('count')?.map(([, total]) => total)).toEqual([5]);
    }
  });
});
