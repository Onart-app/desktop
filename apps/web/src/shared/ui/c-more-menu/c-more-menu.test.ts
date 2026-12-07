import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import CMoreMenu from './index.vue';
import { typedKeys } from '../../../testing/typed-keys.ts';

afterEach(() => {
  document.body.replaceChildren();
});

describe('«Ще» of a row short of room', () => {
  it('lists its entries and reports the one picked', async () => {
    const wrapper = mount(CMoreMenu, {
      attachTo: document.body,
      props: {
        entries: [
          { value: 'fit', label: 'Fit' },
          { value: 'in', label: 'Zoom in', kbd: typedKeys('+') },
        ],
      },
    });
    await wrapper.find('button[aria-label="Ще"]').trigger('click');
    const rows = [...document.body.querySelectorAll<HTMLElement>('[data-menu-row]')];
    expect(rows.map((row) => row.textContent.trim())).toEqual(['Fit', 'Zoom in+']);

    rows[1]?.click();
    expect(wrapper.emitted('pick')).toEqual([['in']]);
  });
});
