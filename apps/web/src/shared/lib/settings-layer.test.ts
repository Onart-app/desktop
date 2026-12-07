import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, provide, ref } from 'vue';

import { SETTINGS_LAYER, useSettingsLayer } from './settings-layer.ts';

import type { SettingsLayer } from './settings-layer.ts';

/** A component that reads the layer the way a section does and hands it back. */
function reader(): { layer: () => SettingsLayer } {
  let found: SettingsLayer | undefined;
  const Reader = defineComponent({
    setup() {
      found = useSettingsLayer();
      return () => h('div');
    },
  });
  return {
    layer: () => {
      mount(Reader);
      if (found === undefined) {
        throw new Error('no layer');
      }
      return found;
    },
  };
}

describe('useSettingsLayer', () => {
  it('is the page’s layer when one is provided', () => {
    const provided: SettingsLayer = { el: ref<HTMLElement | null>(null), open: ref(true) };
    let found: SettingsLayer | undefined;
    const Child = defineComponent({
      setup() {
        found = useSettingsLayer();
        return () => h('div');
      },
    });
    mount(
      defineComponent({
        setup() {
          provide(SETTINGS_LAYER, provided);
          return () => h(Child);
        },
      }),
    );
    expect(found).toBe(provided);
  });

  it('is an idle layer of its own without a page, never shared between callers', () => {
    const one = reader().layer();
    const two = reader().layer();
    expect(one.el.value).toBeNull();
    expect(one.open.value).toBe(false);
    one.open.value = true;
    expect(two.open.value).toBe(false);
  });
});
