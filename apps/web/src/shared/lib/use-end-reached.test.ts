import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';

import { useEndReached } from './use-end-reached.ts';

/** A stand-in `IntersectionObserver`: remembers its options and what it watches, and lets a test say the marker came into view. */
function stubObserver() {
  const made: { options: IntersectionObserverInit | undefined; el: Element[]; closed: boolean }[] =
    [];
  let call: IntersectionObserverCallback | undefined;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly mine: (typeof made)[number];
      constructor(fn: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        call = fn;
        this.mine = { options, el: [], closed: false };
        made.push(this.mine);
      }
      observe(el: Element): void {
        this.mine.el.push(el);
      }
      disconnect(): void {
        this.mine.closed = true;
      }
    },
  );
  return {
    made,
    reach: () => call?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as never),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A list inside a scroller, with a marker that is drawn while `more` is true. */
function listWith(reached: () => void) {
  const more = ref(true);
  const rows = ref(1);
  const marker = ref<HTMLElement | null>(null);
  const Host = defineComponent({
    setup() {
      useEndReached(marker, () => [rows.value, more.value], reached);
      return () =>
        h('div', { class: 'scroller', style: 'overflow-y: auto' }, [
          h('ul'),
          more.value ? h('div', { ref: marker, class: 'end' }) : null,
        ]);
    },
  });
  return { more, rows, wrapper: mount(Host, { attachTo: document.body }) };
}

describe('useEndReached', () => {
  it('calls back when the marker is in view, re-observes after the rows change and lets go when it goes', async () => {
    const seen = stubObserver();
    const reached = vi.fn();
    const { more, rows, wrapper } = listWith(reached);
    await nextTick();
    seen.reach();
    expect(reached).toHaveBeenCalledTimes(1);
    rows.value = 51;
    await nextTick();
    expect(seen.made).toHaveLength(2);
    expect(seen.made[0]?.closed).toBe(true);
    more.value = false;
    await nextTick();
    expect(seen.made.at(-1)?.closed).toBe(true);
    wrapper.unmount();
  });
});
