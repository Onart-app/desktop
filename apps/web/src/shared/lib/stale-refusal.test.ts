import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { describe, expect, it } from 'vitest';

import { useStaleRefusal } from './stale-refusal.ts';

import type { Ref } from 'vue';

function hold(): { refusal: Ref<string | null>; unmount: () => void } {
  let refusal!: Ref<string | null>;
  const wrapper = mount(
    defineComponent({
      setup() {
        refusal = useStaleRefusal<string>();
        return () => h('div');
      },
    }),
  );
  return {
    refusal,
    unmount: () => {
      wrapper.unmount();
    },
  };
}

describe('useStaleRefusal', () => {
  it('clears when the window regains focus', () => {
    const { refusal } = hold();
    refusal.value = 'Offline';
    window.dispatchEvent(new Event('focus'));
    expect(refusal.value).toBeNull();
  });

  it('clears when the tab becomes visible again', () => {
    const { refusal } = hold();
    refusal.value = 'Offline';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refusal.value).toBeNull();
  });

  it('listens no more once the section is gone', () => {
    const { refusal, unmount } = hold();
    unmount();
    refusal.value = 'Offline';
    window.dispatchEvent(new Event('focus'));
    expect(refusal.value).toBe('Offline');
  });
});
