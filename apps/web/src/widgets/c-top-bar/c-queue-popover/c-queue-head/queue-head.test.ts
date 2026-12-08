import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CQueueHead from './index.vue';

describe('the queue head', () => {
  it('says a frame 41.7 % done as 41, the number the tile and the history circle say', () => {
    const wrapper = mount(CQueueHead, {
      props: {
        paused: false,
        waiting: true,
        frozen: false,
        phone: false,
        eta: null,
        parts: ['2 / 4'],
        segments: [0.417],
        progress: 0.417,
      },
    });
    expect(wrapper.find('[data-testid="queue-segments"]').attributes('aria-valuenow')).toBe('41');
  });
});
