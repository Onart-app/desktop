import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { escape, toasts, typeSettled, useNetworkHarness } from './network-harness.ts';
import { find, onPage, openApp, settingsReady } from './settings-harness.ts';

import type { SourceKeysPatch } from '@onart/contracts';

useNetworkHarness();

/** A fake studio whose `settings.set` keeps the `sourceKeys` patch, flips the stored flags and sends `settings.changed`. */
function keysStudio() {
  const base = fakeSettingsStudio();
  base.settings = { ...base.settings, sourceKeys: { huggingfaceSet: false, civitaiSet: false } };
  const feed = base.gallery.studio;
  const sets: SourceKeysPatch[] = [];
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    settings: {
      ...client.settings,
      set: (input: { sourceKeys?: SourceKeysPatch }) => {
        const patch = input.sourceKeys ?? {};
        sets.push(structuredClone(patch));
        const was = base.settings.sourceKeys ?? { huggingfaceSet: false, civitaiSet: false };
        base.settings = {
          ...base.settings,
          sourceKeys: {
            huggingfaceSet:
              patch.huggingface === undefined ? was.huggingfaceSet : patch.huggingface !== '',
            civitaiSet: patch.civitai === undefined ? was.civitaiSet : patch.civitai !== '',
          },
        };
        feed.emit({
          id: 1500 + sets.length,
          type: 'settings.changed',
          at: '2026-11-15T10:00:00.000Z',
          data: structuredClone(base.settings),
        });
        return Promise.resolve(structuredClone(base.settings));
      },
    },
  } as unknown as typeof feed.client;
  return { base, sets };
}

const field = (name: string) =>
  onPage(`[data-testid="source-key-${name}"] input`) as HTMLInputElement;
const rowText = () => find('[data-testid="settings-source-keys"]')?.textContent.trim() ?? '';

describe('«Ключі джерел» in «Хмарні моделі»', () => {
  it('stores a key on leaving its field with one settings.set of only that key, names the stored source on the row and forgets it with ✕', async () => {
    const { base, sets } = keysStudio();
    await openApp('/settings/cloud', base);
    await settingsReady();
    await until(() => {
      expect(rowText()).toContain(w().web.shared.lib.hubWords.noKeysStored);
    });

    click(onPage('[data-testid="source-keys-open"]'));
    await until(() => {
      expect(find('[data-testid="source-keys-page"]')).not.toBeNull();
    });
    expect(field('civitai').placeholder).toBe(w().web.widgets.cSettingsSources.keyNone);
    (await typeSettled(field('huggingface'), 'hf_typed_token')).blur();
    await until(() => {
      expect(sets).toEqual([{ huggingface: 'hf_typed_token' }]);
      expect(field('huggingface').placeholder).toBe(w().web.widgets.cSettingsSources.keySet);
    });
    // the typed text is gone from the field and nothing says it: no toast
    expect(field('huggingface').value).toBe('');
    expect(toasts()).toEqual([]);

    escape();
    await until(() => {
      expect(find('[data-testid="source-keys-page"]')).toBeNull();
      expect(rowText()).toContain('Hugging Face');
      expect(rowText()).not.toContain(w().web.shared.lib.hubWords.noKeysStored);
      // the focus is back on the gear
      expect(document.activeElement).toBe(onPage('[data-testid="source-keys-open"]'));
    });

    click(onPage('[data-testid="source-keys-open"]'));
    await until(() => {
      expect(find('[data-testid="source-key-huggingface-drop"]')).not.toBeNull();
    });
    click(onPage('[data-testid="source-key-huggingface-drop"]'));
    await until(() => {
      expect(sets.at(-1)).toEqual({ huggingface: '' });
      expect(field('huggingface').placeholder).toBe(w().web.widgets.cSettingsSources.keyNone);
    });
  });
});
