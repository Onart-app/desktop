import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, h, ref } from 'vue';

import {
  offerSectionKey,
  stepSectionBack,
  useSectionEscape,
  useSectionKey,
} from './section-keys.ts';

const press = (): KeyboardEvent =>
  new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', cancelable: true });

describe('section keys', () => {
  it('offers a key to a mounted section only, and stops once it is unmounted', () => {
    const seen: string[] = [];
    const widget = defineComponent({
      setup() {
        useSectionKey((event) => {
          seen.push(event.key);
          return true;
        });
        return () => h('div');
      },
    });
    expect(offerSectionKey(press())).toBe(false);
    const app = createApp(widget);
    app.mount(document.createElement('div'));
    expect(offerSectionKey(press())).toBe(true);
    expect(seen).toEqual(['Escape']);
    app.unmount();
    expect(offerSectionKey(press())).toBe(false);
  });
});

describe('the phone’s «Назад» through the section’s Esc', () => {
  it('steps back as Esc does while a section is mounted, and leaves the step to the window otherwise', () => {
    const open = ref(true);
    const widget = defineComponent({
      setup() {
        useSectionEscape(ref(null), (event) => {
          if (open.value) {
            open.value = false;
            event.preventDefault();
            return true;
          }
          return false;
        });
        return () => h('div');
      },
    });
    expect(stepSectionBack()).toBe(false);
    const app = createApp(widget);
    app.mount(document.createElement('div'));
    expect(stepSectionBack()).toBe(true);
    expect(open.value).toBe(false);
    expect(stepSectionBack()).toBe(false);
    app.unmount();
    expect(stepSectionBack()).toBe(false);
  });
});
