import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import { w } from '../../i18n/index.ts';
import CHubFiles from './index.vue';

import type { HubFileRow } from './index.vue';

const row = (path: string, extra: Partial<HubFileRow> = {}): HubFileRow => ({
  path,
  word: null,
  hint: undefined,
  size: '2GB',
  action: 'download',
  label: 'Завантажити (2GB)',
  ...extra,
});

describe('c-hub-files', () => {
  it('acts by the path of the line: download, cancel and the trash of a file that is here', async () => {
    const wrapper = mount(CHubFiles, {
      props: {
        testPrefix: 'llm',
        files: [
          row('a/Q4.gguf'),
          row('a/Q6.gguf', { action: 'cancel', word: '42%' }),
          row('a/Q8.gguf', { action: 'installed', remove: { blocked: null } }),
        ],
      },
    });
    await wrapper.get('[data-testid="llm-file-download"]').trigger('click');
    await wrapper.get('[data-testid="llm-file-cancel"]').trigger('click');
    await wrapper.get('[data-testid="llm-file-delete"]').trigger('click');
    expect(wrapper.emitted('download')).toEqual([['a/Q4.gguf']]);
    expect(wrapper.emitted('cancel')).toEqual([['a/Q6.gguf']]);
    expect(wrapper.emitted('remove')).toEqual([['a/Q8.gguf']]);
  });

  it('takes no press on a blocked trash, and keeps the trash on a file placed by hand', async () => {
    const wrapper = mount(CHubFiles, {
      props: {
        testPrefix: 'llm',
        files: [
          row('a/busy.gguf', { action: 'installed', remove: { blocked: 'Іде генерація' } }),
          row('a/mine.gguf', { action: 'installed', placed: true, remove: { blocked: null } }),
        ],
      },
    });
    const trashes = wrapper.findAll('[data-testid="llm-file-delete"]');
    expect(trashes).toHaveLength(2);
    await trashes[0]?.trigger('click');
    expect(wrapper.emitted('remove')).toBeUndefined();
    await trashes[1]?.trigger('click');
    expect(wrapper.emitted('remove')).toEqual([['a/mine.gguf']]);
  });

  it('draws the hand, the shared mark naming every holder and the folder-eye only on the rows that have them', async () => {
    const wrapper = mount(CHubFiles, {
      props: {
        testPrefix: 'llm',
        files: [
          row('a/mine.gguf', {
            action: 'installed',
            placed: true,
            usedBy: ['FLUX.1 dev', 'HiDream'],
            reveal: true,
            remove: { blocked: null },
          }),
          row('a/plain.gguf', { action: 'installed', remove: { blocked: null } }),
        ],
      },
    });
    const mine = wrapper.find('[data-testid="llm-file-a/mine.gguf"]');
    const plain = wrapper.find('[data-testid="llm-file-a/plain.gguf"]');
    expect(mine.find('[data-testid="llm-file-placed"]').exists()).toBe(true);
    const shared = mine.get('[data-testid="llm-file-shared"]');
    expect(shared.text()).toBe(w().web.shared.lib.hubWords.sharedMark);
    expect(shared.attributes('aria-label')).toBe(
      w().web.shared.lib.hubWords.alsoUsedBy('FLUX.1 dev, HiDream'),
    );
    expect(plain.find('[data-testid="llm-file-placed"]').exists()).toBe(false);
    expect(plain.find('[data-testid="llm-file-shared"]').exists()).toBe(false);
    expect(plain.find('[data-testid="llm-file-reveal"]').exists()).toBe(false);
    await mine.get('[data-testid="llm-file-reveal"]').trigger('click');
    expect(wrapper.emitted('reveal')).toEqual([['a/mine.gguf']]);
  });
});

describe('c-hub-files fit', () => {
  it('names the fit on its bar, and holds no room for a bar of an unread file or a file never run', () => {
    const wrapper = mount(CHubFiles, {
      props: {
        testPrefix: 'llm',
        files: [
          row('a/Q4.gguf', {
            fit: 'partial',
            need: '≈ 9,2GB',
            needHint: 'Takes ≈ 9.2GB',
          }),
          row('a/Q6.gguf', { fit: 'unknown' }),
          row('a/mmproj.gguf'),
        ],
      },
    });
    const bars = wrapper.findAll('[data-testid="llm-file-fit"]');
    expect(bars).toHaveLength(1);
    expect(bars[0]?.attributes('aria-label')).toBe(w().web.shared.lib.fitWords.hint.partial);
    expect(wrapper.get('[data-testid="llm-file-need"]').attributes('aria-label')).toBe(
      'Takes ≈ 9.2GB',
    );
  });
});
