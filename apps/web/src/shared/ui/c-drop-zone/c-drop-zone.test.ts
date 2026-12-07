import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { startCarry } from '../../lib/index.ts';
import { carryIds } from '../../../testing/carry.ts';
import CDropZone from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

afterEach(() => {
  window.dispatchEvent(new Event('dragend'));
  document.body.replaceChildren();
});

/** A drag event with a fake `DataTransfer` carrying `types`, the frame payload and files. */
const dragEvent = (
  type: string,
  transfer: { types?: string[]; data?: Record<string, string>; files?: File[] } = {},
): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: transfer.types ?? [],
      files: transfer.files ?? [],
      dropEffect: 'none',
      getData: (key: string) => transfer.data?.[key] ?? '',
    },
  });
  return event;
};

const mountZone = (accepts: ('frame' | 'file')[]): VueWrapper =>
  mount(CDropZone, {
    attachTo: document.body,
    props: { accepts, label: 'Додати в референси', sub: 'Зобр. 2' },
    slots: { default: '<p class="inside">вміст</p>' },
  });

describe('c-drop-zone', () => {
  it('in the shell, the OS drag of gallery frames coming back and dropped on it emits frames, not files', async () => {
    Reflect.set(window, 'onartShell', {
      // Electron's startDrag answers when the OS drag ends (its modal loop): still out while it comes back
      startDrag: () => new Promise(() => undefined),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: () => Promise.resolve(null),
    });
    try {
      const wrapper = mountZone(['frame', 'file']);
      const pointer = (type: string, x: number): PointerEvent =>
        new PointerEvent(type, {
          bubbles: true,
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          clientX: x,
          clientY: 100,
        });
      startCarry(pointer('pointerdown', 100), ['frm_0000000001'], {
        onFail: () => undefined,
        hitTest: () => null,
      });
      window.dispatchEvent(pointer('pointermove', 150));
      window.dispatchEvent(pointer('pointermove', -5));
      window.dispatchEvent(dragEvent('dragenter', { types: ['Files'] }));
      await nextTick();
      wrapper
        .get('.c-drop-zone__target')
        .element.dispatchEvent(dragEvent('drop', { types: ['Files'] }));
      expect(wrapper.emitted('frames')?.[0]).toEqual([['frm_0000000001']]);
      expect(wrapper.emitted('files')).toBeUndefined();
    } finally {
      Reflect.deleteProperty(window, 'onartShell');
    }
  });

  it('is a drop target of the pointer carry on its wrapper: the target lights up under the pointer and a release emits the ids', async () => {
    const wrapper = mountZone(['frame', 'file']);
    expect(wrapper.attributes('data-drop-target')).toBeDefined();
    const carry = carryIds(['frm_0000000001', 'frm_0000000002']);
    await nextTick();
    const target = wrapper.get('.c-drop-zone__target');
    expect(document.documentElement.dataset.drag).toBe('carry');

    carry.over(target.element);
    await nextTick();
    expect(document.documentElement.dataset.drag).toBe('over');

    carry.over(document.body);
    await nextTick();
    expect(document.documentElement.dataset.drag).toBe('carry');

    carry.over(wrapper.get('.inside').element);
    carry.release();
    await nextTick();
    expect(wrapper.emitted('frames')?.[0]).toEqual([['frm_0000000001', 'frm_0000000002']]);
    expect(wrapper.find('.c-drop-zone__target').exists()).toBe(false);
  });

  it('is no target for a carry when it takes only files, and none once it is unmounted', () => {
    const filesOnly = mountZone(['file']);
    const carry = carryIds(['frm_0000000001']);
    carry.over(filesOnly.get('.c-drop-zone').element);
    expect(document.documentElement.dataset.drag).toBe('carry');
    carry.cancel();

    const wrapper = mountZone(['frame']);
    const element = wrapper.get('.c-drop-zone').element;
    expect(element.hasAttribute('data-drop-target')).toBe(true);
    wrapper.unmount();
    expect(element.hasAttribute('data-drop-target')).toBe(false);
  });

  it('emits every file of a file drop, so the owner can refuse what it cannot take', async () => {
    const wrapper = mountZone(['file']);
    window.dispatchEvent(dragEvent('dragenter', { types: ['Files'] }));
    await nextTick();
    const png = new File(['x'], 'a.png', { type: 'image/png' });
    const txt = new File(['x'], 'a.txt', { type: 'text/plain' });
    const bare = new File(['x'], 'noext', { type: '' });

    wrapper
      .get('.c-drop-zone__target')
      .element.dispatchEvent(dragEvent('drop', { types: ['Files'], files: [png, txt, bare] }));
    expect(wrapper.emitted('files')?.[0]).toEqual([[png, txt, bare]]);

    wrapper
      .get('.c-drop-zone__target')
      .element.dispatchEvent(dragEvent('drop', { types: ['Files'], files: [] }));
    expect(wrapper.emitted('files')).toHaveLength(1);
  });
});
