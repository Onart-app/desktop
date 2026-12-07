import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import CDiskRow from './index.vue';

const mountRow = (holders: readonly string[]) =>
  mount(CDiskRow, {
    props: {
      state: 'tick',
      kind: 'diffusion',
      label: 'qwen3vl_8b_w4a8',
      line: 'Кодувальник тексту',
      holders,
      bytes: 6_000_000_000,
      share: 0.5,
      ticked: false,
    },
  });

describe('c-disk-row shared mark', () => {
  it('wears one mark whose tooltip names every holder, never a count', () => {
    const row = mountRow(['Qwen-Image 2.1', 'Qwen-Image 2.1 Turbo', 'HiDream']);
    const mark = row.get('[role="img"]');
    expect(mark.text()).toBe(w().web.shared.lib.hubWords.sharedMark);
    expect(mark.attributes('aria-label')).toBe(
      w().web.shared.lib.hubWords.alsoUsedBy('Qwen-Image 2.1, Qwen-Image 2.1 Turbo, HiDream'),
    );
  });

  it('wears none on a file nobody else uses', () => {
    expect(mountRow([]).find('[role="img"]').exists()).toBe(false);
  });
});
