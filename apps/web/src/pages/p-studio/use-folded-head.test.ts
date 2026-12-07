import { effectScope, nextTick, ref } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';

import { useFoldedHeadWidth } from './use-folded-head.ts';

// happy-dom has no layout: the panel's width and its workspace part's items get the widths a test sets.

let scope = effectScope();
afterEach(() => {
  scope.stop();
  scope = effectScope();
});

function box(rect: { left: number; right: number }): HTMLElement {
  const el = document.createElement('span');
  el.getBoundingClientRect = () => ({ ...rect, width: rect.right - rect.left }) as DOMRect;
  return el;
}

/** A panel whose head row is `offsetWidth` wide and whose workspace part (mark, name) spans `from`..`to`. */
function panelOf(offsetWidth: number, from: number, to: number) {
  const panel = document.createElement('nav');
  Object.defineProperty(panel, 'offsetWidth', { value: offsetWidth, configurable: true });
  const content = document.createElement('div');
  content.dataset.headContent = '';
  const mark = box({ left: from, right: from + 32 });
  const label = box({ left: from + 36, right: to });
  content.append(mark, label);
  panel.append(content);
  return { panel, label };
}

describe('the folded head’s width', () => {
  it('is the folded panel’s own width, and follows the workspace’s name while the panel hangs open', async () => {
    const folded = ref(true);
    const name = ref<string | undefined>('Основний');
    const { panel, label } = panelOf(300, 16, 180);
    const el = ref<HTMLElement | null>(panel);
    const width = scope.run(() => useFoldedHeadWidth(el, folded, name));
    if (width === undefined) {
      throw new Error('no scope');
    }
    await nextTick();
    expect(width.value).toBe(300);

    // the panel opens (a tablet: it hangs over the line); the old width stays while nothing changed
    folded.value = false;
    await nextTick();
    expect(width.value).toBe(300);

    // renamed while open: the name is 40 px wider, so is the head
    label.getBoundingClientRect = () => ({ left: 52, right: 220, width: 168 }) as DOMRect;
    name.value = 'Дуже довга назва простору';
    await nextTick();
    expect(width.value).toBe(340);

    // folded again: the panel's own width is the truth
    folded.value = true;
    await nextTick();
    expect(width.value).toBe(300);
  });

  it('stays unset while the panel was never folded', async () => {
    const { panel } = panelOf(300, 16, 180);
    const width = scope.run(() =>
      useFoldedHeadWidth(ref(panel), ref(false), ref<string | undefined>('Основний')),
    );
    await nextTick();
    expect(width?.value).toBeNull();
  });
});
