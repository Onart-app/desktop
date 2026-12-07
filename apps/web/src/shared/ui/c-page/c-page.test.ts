import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';

import CPage from './index.vue';
import CPageGroup from './c-page-group/index.vue';
import CPageRow from './c-page-row/index.vue';
import { linesBefore } from './page-stack.ts';

describe('the hairlines of a page', () => {
  it('draws one above each row, none above the first item of a headless page, one under a head, none inside a free block', () => {
    expect(linesBefore(['row', 'row', 'free', 'row'], false)).toEqual([false, true, false, true]);
    expect(linesBefore(['free', 'free', 'row'], true)).toEqual([true, false, true]);
  });
});

const Nothing = defineComponent({ setup: () => () => null });

describe('a page item that draws nothing', () => {
  const rows = () => [
    h(CPageRow, { cells: 1 }),
    h(CPageRow, null, () => h(Nothing)),
    h(CPageGroup, { title: 'Group' }),
  ];
  const lines = (wrapper: ReturnType<typeof mount>): number =>
    wrapper.findAll('[role="separator"]').length;

  it('still has its hairline above it: the layer draws the line, not the content', () => {
    // a headless page has none above its first item; a head's own line stands above the first
    expect(lines(mount(CPage, { slots: { default: rows } }))).toBe(2);
    expect(
      lines(
        mount(CPage, {
          props: { head: { testPrefix: 'x', title: 'Server' } },
          slots: { default: rows },
        }),
      ),
    ).toBe(3);
  });
});
