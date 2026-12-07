import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import CSegments from './index.vue';

describe('c-segments', () => {
  it('draws a stretch for each part with a share, in order, and none for a part without', () => {
    const wrapper = mount(CSegments, {
      props: {
        parts: [
          { kind: 'a', share: 0.25 },
          { kind: 'b', share: 0 },
          { kind: 'c', share: 0.75 },
        ],
      },
    });
    const kinds = wrapper.findAll('[data-kind]').map((part) => part.attributes('data-kind'));
    expect(kinds).toEqual(['a', 'c']);
  });
});
