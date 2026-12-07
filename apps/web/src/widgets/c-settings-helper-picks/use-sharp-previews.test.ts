import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { fakeSettingsStudio } from '../../testing/settings-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useSharpPreviews } from './use-sharp-previews.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { SettingsSetInput } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** A fake studio whose `settings.set` keeps the previews switch. */
function studioWith(options: { refuseSet?: boolean } = {}) {
  const studio = fakeSettingsStudio();
  const sets: SettingsSetInput[] = [];
  const base = studio.gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  const client = {
    ...base,
    settings: {
      ...base.settings,
      set: (input: SettingsSetInput) => {
        if (options.refuseSet === true) {
          return Promise.reject(new Error('refused'));
        }
        sets.push(structuredClone(input));
        studio.settings = {
          ...studio.settings,
          previews: {
            sharp: input.previews?.sharp ?? false,
            ...(input.previews?.decoder === undefined || input.previews.decoder === ''
              ? {}
              : { decoder: input.previews.decoder }),
          },
        };
        return Promise.resolve(structuredClone(studio.settings));
      },
    },
  } as unknown as StudioClient;
  const mounted = mountHooks(client, () => useSharpPreviews());
  opened.push(mounted);
  /** Resolves once the settings and the rows the cell reads have arrived. */
  const loaded = () =>
    until(() => {
      expect(mounted.queryClient.isFetching()).toBe(0);
    });
  return { api: mounted.api, sets, loaded };
}

describe('useSharpPreviews', () => {
  it('starts off, sends one settings.set per pick, «Авто» forgets the decoder pick, and follows the stored value', async () => {
    const { api, sets, loaded } = studioWith();
    await loaded();
    expect(api.cell.value.value).toBe('off');

    await api.choose('file:taef1_decoder.pth');
    expect(sets).toEqual([{ previews: { sharp: true, decoder: 'taef1_decoder.pth' } }]);
    await until(() => {
      expect(api.cell.value.value).toBe('file:taef1_decoder.pth');
    });

    await api.choose('auto');
    expect(sets.at(-1)).toEqual({ previews: { sharp: true, decoder: '' } });
    await until(() => {
      expect(api.cell.value.value).toBe('auto');
    });

    // the same choice again sends nothing
    await api.choose('auto');
    expect(sets).toHaveLength(2);
  });

  it('puts the choice back with «Не збережено» when the studio refuses', async () => {
    const { api, loaded } = studioWith({ refuseSet: true });
    await loaded();

    await api.choose('auto');

    expect(api.cell.value.value).toBe('off');
    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.widgets.cSettingsHelperPicks.notSaved,
    ]);
  });
});
