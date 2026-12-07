import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { w } from '../../i18n/index.ts';
import CHubReadme from './index.vue';

/** happy-dom lays nothing out: the box's heights are what the clamp would leave. */
function mountWith(box: { scrollHeight: number; clientHeight: number }) {
  const heights = (target: object): void => {
    Object.defineProperty(target, 'scrollHeight', { configurable: true, value: box.scrollHeight });
    Object.defineProperty(target, 'clientHeight', { configurable: true, value: box.clientHeight });
  };
  heights(HTMLElement.prototype);
  return mount(CHubReadme, {
    props: {
      testPrefix: 'llm',
      doc: [{ t: 'p', children: [{ t: 'text', text: 'Довгий опис моделі' }] }],
    },
  });
}

describe('c-hub-readme', () => {
  it('ends a cut description with «Читати повністю», which shows it whole, takes the link away and offers «Згорнути»', async () => {
    const wrapper = mountWith({ scrollHeight: 300, clientHeight: 240 });
    await flushPromises();
    const more = wrapper.get('[data-testid="llm-readme-more"]');
    expect(more.text()).toBe(w().common.readFull);
    await more.trigger('click');
    expect(wrapper.find('[data-testid="llm-readme-more"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="llm-readme-less"]').exists()).toBe(true);
  });
});
