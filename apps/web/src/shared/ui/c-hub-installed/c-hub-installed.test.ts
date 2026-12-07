import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CHubInstalled from './index.vue';

import type { StatusRowView } from '../../lib/index.ts';

const INSTALLED: StatusRowView = {
  state: 'installed',
  lead: 'Встановлено',
  size: '4,2GB',
  word: null,
  hint: undefined,
  folder: true,
  install: false,
  cancel: false,
  remove: true,
  blocked: null,
  refused: null,
  locked: false,
};
const ABSENT: StatusRowView = {
  ...INSTALLED,
  state: 'absent',
  lead: 'Не встановлено',
  folder: false,
  install: true,
  remove: false,
};

afterEach(() => {
  vi.useRealTimers();
});

describe('c-hub-installed: the row’s buttons right after a state change', () => {
  it('ignores the second click of a double-click on «Видалити» that lands on «Встановити», and takes a later one', async () => {
    vi.useFakeTimers();
    const wrapper = mount(CHubInstalled, { props: { testPrefix: 'lora', row: INSTALLED } });
    await wrapper.get('[data-testid="lora-delete"]').trigger('click');
    expect(wrapper.emitted('remove')).toHaveLength(1);

    await wrapper.setProps({ row: ABSENT });
    await wrapper.get('[data-testid="lora-install"]').trigger('click');
    expect(wrapper.emitted('install')).toBeUndefined();

    vi.advanceTimersByTime(500);
    await wrapper.get('[data-testid="lora-install"]').trigger('click');
    expect(wrapper.emitted('install')).toHaveLength(1);
  });

  it('gives the focus to the page when the button that held it goes while the state stays', async () => {
    const page = document.createElement('div');
    page.tabIndex = -1;
    document.body.append(page);
    const partly: StatusRowView = { ...ABSENT, install: false, remove: true };
    const wrapper = mount(CHubInstalled, {
      props: { testPrefix: 'lora', row: partly },
      attachTo: page,
    });
    wrapper.get<HTMLElement>('[data-testid="lora-delete"]').element.focus();
    await wrapper.setProps({ row: { ...partly, remove: false } });
    await flushPromises();
    expect(document.activeElement).toBe(page);
    wrapper.unmount();
    page.remove();
  });
});
