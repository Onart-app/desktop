import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';

import CCatalogCard from './index.vue';

import type { CatalogFact, CatalogStats, HeadMark } from './catalog-card-types.ts';

const FACTS: readonly CatalogFact[] = [
  { icon: 'author', text: 'unsloth', slot: 1 },
  { icon: 'preview', text: 'зір', slot: 2 },
  { icon: 'hearing', text: 'слух', slot: 3 },
];
const MARKS: readonly HeadMark[] = [{ icon: 'fit', label: 'Швидко: влазить у VRAM', tone: 'ok' }];
/** The props the tests give a card: the ones the component declares, typed here because the linter cannot read a `.vue` file's. */
interface CardProps {
  testPrefix: string;
  id: string;
  name: string;
  title?: string;
  stats?: CatalogStats | undefined;
  marks?: readonly HeadMark[];
  facts?: readonly CatalogFact[];
  word?: string | null;
  size?: string;
  action?: 'download' | 'cancel' | 'installed' | null;
  label?: string;
  lead?: 'thumb' | 'none';
  still?: boolean;
}

const base: CardProps = {
  testPrefix: 'llm',
  id: 'owner/repo',
  name: 'Qwen3.5-4B',
  title: 'owner/repo',
  stats: { likes: '1,2 тис.', downloads: '3,4 млн' },
  marks: MARKS,
  facts: FACTS,
  word: null,
  size: '4,2GB',
  action: 'download',
  label: 'Завантажити (4,2GB)',
};

describe('c-catalog-card: the user’s card', () => {
  it('opens on a press of the row or of the name, and the slot acts without opening', async () => {
    const wrapper = mount(CCatalogCard, { props: base });
    await wrapper.trigger('click');
    await wrapper.get('[data-testid="llm-name"]').trigger('click');
    expect(wrapper.emitted('open')).toEqual([['owner/repo'], ['owner/repo']]);
    await wrapper.get('[data-testid="llm-download"]').trigger('click');
    expect(wrapper.emitted('download')).toEqual([['owner/repo']]);
    expect(wrapper.emitted('open')).toHaveLength(2);
  });
});

describe('c-catalog-card: a page appended to the list', () => {
  /**
   * Counts the updates of every card by its id: a card “drawn again” is a card whose component updated. (Its `facts` prop tells the
   * card from the name inside it, whose tooltip target arrives with the first render, as every tooltip's does.)
   */
  function counter(): { counts: Map<string, number>; updated: () => void } {
    const counts = new Map<string, number>();
    const updated = function (this: {
      $props?: { id?: unknown; testPrefix?: unknown; facts?: unknown };
    }): void {
      const { id, testPrefix, facts } = this.$props ?? {};
      if (testPrefix === 'llm' && typeof id === 'string' && facts !== undefined) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    };
    return { counts, updated };
  }

  it('draws no card that was already drawn again', async () => {
    const { counts, updated } = counter();
    // the caller keeps one props object per row, as the widgets do with their per-row words
    const propsOf = new Map<string, CardProps>();
    const rowProps = (id: string): CardProps => {
      const known = propsOf.get(id);
      if (known !== undefined) {
        return known;
      }
      const made: CardProps = {
        ...base,
        id,
        name: id,
        stats: { ...base.stats },
        facts: [...FACTS],
      };
      propsOf.set(id, made);
      return made;
    };
    const ids = ref(['a', 'b', 'c']);
    const List = defineComponent({
      setup: () => () =>
        h(
          'ul',
          ids.value.map((id) => h(CCatalogCard, { key: id, ...rowProps(id) })),
        ),
    });
    const wrapper = mount(List, { global: { mixins: [{ updated }] } });
    expect(wrapper.findAll('.c-catalog-card')).toHaveLength(3);
    ids.value = [...ids.value, 'd', 'e'];
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll('.c-catalog-card')).toHaveLength(5);
    expect([...counts.entries()]).toEqual([]);
  });

  it('would draw them all again if the caller rebuilt the rows: the counter counts (control)', async () => {
    const { counts, updated } = counter();
    const ids = ref(['a', 'b']);
    const List = defineComponent({
      setup: () => () =>
        h(
          'ul',
          ids.value.map((id) =>
            h(CCatalogCard, { key: id, ...base, id, name: id, facts: [...FACTS] }),
          ),
        ),
    });
    const wrapper = mount(List, { global: { mixins: [{ updated }] } });
    ids.value = [...ids.value, 'c'];
    await wrapper.vm.$nextTick();
    expect([...counts.keys()].toSorted()).toEqual(['a', 'b']);
  });
});
