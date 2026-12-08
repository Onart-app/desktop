import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import CRefCircles from './index.vue';

import type { RefCircleItem } from './ref-circles.ts';

const item = (key: string, extra: Partial<RefCircleItem> = {}): RefCircleItem => ({
  key,
  src: `/files/${key}`,
  hint: `Версія ${key}\nЧас`,
  ...extra,
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('a work in progress and the badge words', () => {
  it('names the badge with the item’s own words, and reports the removal', async () => {
    const wrapper = mount(CRefCircles, {
      props: { items: [item('a', { removable: true, removeLabel: 'Remove for good' })] },
    });
    const badge = wrapper.find('[data-testid="ref-circle-remove"]');
    expect(badge.attributes('aria-label')).toBe('Remove for good');
    await badge.trigger('click');
    expect(wrapper.emitted('remove')).toEqual([['a']]);
  });
});

describe('a work in progress that can be cancelled', () => {
  const work = item('w', {
    plain: true,
    progress: 0.2,
    src: undefined,
    removable: true,
    removeLabel: 'Зняти кадр',
    hint: '1 / 6\nWorking',
  });

  it('is a button Tab reaches, named by its tooltip, whose press opens nothing', async () => {
    const wrapper = mount(CRefCircles, { props: { items: [item('a'), work] } });
    const cell = wrapper
      .findAll('[data-testid="ref-circle"]')[1]
      ?.find('button.c-ref-circles__circle');
    expect(cell?.exists()).toBe(true);
    expect(cell?.attributes('aria-label')).toBe('1 / 6: Working');
    await cell?.trigger('click');
    expect(wrapper.emitted('pick')).toBeUndefined();
  });

  it('is cancelled by Delete on its button and by its badge', async () => {
    const wrapper = mount(CRefCircles, { props: { items: [work] } });
    await wrapper
      .find('button.c-ref-circles__circle')
      .trigger('keydown', { key: 'Delete', code: 'Delete' });
    await wrapper.find('[data-testid="ref-circle-remove"]').trigger('click');
    expect(wrapper.emitted('remove')).toEqual([['w'], ['w']]);
  });
});

describe('the cells of a request under way', () => {
  it('says the share of the seed that draws as a percent, and the place of a seed that waits, which opens nothing', async () => {
    const wrapper = mount(CRefCircles, {
      props: {
        square: true,
        items: [
          item('a'),
          item('d', { plain: true, fill: 0.42, removable: false }),
          item('q', { src: undefined, plain: true, queued: '3/4', removable: false }),
        ],
      },
    });
    expect(wrapper.find('[data-testid="ref-circle-percent"]').text()).toBe('42%');
    expect(wrapper.find('[data-testid="ref-circle-place"]').text()).toBe('3/4');
    await wrapper.findAll('[data-testid="ref-circle"]')[2]?.trigger('click');
    expect(wrapper.emitted('pick')).toBeUndefined();
    expect(wrapper.findAll('[data-testid="ref-circle-remove"]')).toHaveLength(0);
  });

  it('says a seed 41.7 % done as 41, the number the tile and the queue head say', () => {
    const wrapper = mount(CRefCircles, {
      props: { items: [item('d', { plain: true, fill: 0.417, removable: false })] },
    });
    expect(wrapper.find('[data-testid="ref-circle-percent"]').text()).toBe('41%');
  });
});
