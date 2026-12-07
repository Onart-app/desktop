import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, provide, ref } from 'vue';

import { useHubPictures } from './hub-pictures.ts';
import { SETTINGS_LAYER } from './settings-layer.ts';

import type { HubPictures } from './hub-pictures.ts';
import { until } from '../../testing/until.ts';

const KEY_A = `/hub/images/${'a'.repeat(32)}`;
const KEY_B = `/hub/images/${'b'.repeat(32)}`;

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A card with `images` in a settings page whose layer is `open`. */
function card(initial: { thumb: string; prompt?: string }[]) {
  const images = ref(initial);
  const open = ref(false);
  let pictures: HubPictures | undefined;
  const inner = defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null);
      pictures = useHubPictures(() => images.value, root);
      return () =>
        h(
          'div',
          { ref: root },
          [0, 1].map((i) => h('button', { 'data-testid': 'hub-strip-tile' }, String(i))),
        );
    },
  });
  // the settings page provides its layer to the card below it
  const host = defineComponent({
    setup() {
      provide(SETTINGS_LAYER, { el: ref(null), open });
      return () => h(inner);
    },
  });
  const wrapper = mount(host, { attachTo: document.body });
  if (pictures === undefined) {
    throw new Error('not set up');
  }
  return { wrapper, images, open, pictures };
}

const narrowWindow = (): void => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
};

describe('useHubPictures', () => {
  it("serves the studio's previews to the strip, never the pinned URL", () => {
    const { pictures } = card([{ thumb: KEY_A, prompt: 'a fox' }, { thumb: KEY_B }]);
    expect(pictures.strip.value).toEqual([
      {
        preview: `${KEY_A}?w=256`,
        srcset: `${KEY_A}?w=256 256w, ${KEY_A}?w=768 768w`,
        prompt: 'a fox',
      },
      {
        preview: `${KEY_B}?w=256`,
        srcset: `${KEY_B}?w=256 256w, ${KEY_B}?w=768 768w`,
        prompt: undefined,
      },
    ]);
  });

  it("opens the viewer on the original, with the tile's preview as the stand-in for that picture only, and makes the window inert", () => {
    const { pictures, open } = card([{ thumb: KEY_A }, { thumb: KEY_B }]);
    expect(pictures.showing.value).toBe(false);
    pictures.show(1, `${KEY_B}?w=256`);
    expect(open.value).toBe(true);
    expect(pictures.showing.value).toBe(true);
    expect(pictures.at.value).toBe(1);
    expect(pictures.viewer.value.map((one) => one.src)).toEqual([KEY_A, KEY_B]);
    expect(pictures.viewer.value.map((one) => one.standIn)).toEqual([undefined, `${KEY_B}?w=256`]);
  });

  it('serves the 1600 px preview in the phone form', () => {
    narrowWindow();
    const { pictures } = card([{ thumb: KEY_A }]);
    expect(pictures.narrow.value).toBe(true);
    expect(pictures.viewer.value[0]?.src).toBe(`${KEY_A}?w=1600`);
  });

  it('closes, frees the window and returns the focus to the tile it opened on', async () => {
    const { pictures, open, wrapper } = card([{ thumb: KEY_A }, { thumb: KEY_B }]);
    pictures.show(1, '');
    await pictures.hide(true, true);
    expect(open.value).toBe(false);
    expect(pictures.showing.value).toBe(false);
    expect(document.activeElement).toBe(wrapper.findAll('button')[1]?.element);
    // closing again is a no-op
    await pictures.hide(true);
  });

  it('closes by itself when the pictures change and when the card goes', async () => {
    const { pictures, open, images, wrapper } = card([{ thumb: KEY_A }]);
    pictures.show(0, '');
    images.value = [{ thumb: KEY_B }];
    await until(() => {
      expect(pictures.showing.value).toBe(false);
    });
    pictures.show(0, '');
    wrapper.unmount();
    await until(() => {
      expect(open.value).toBe(false);
    });
  });
});
