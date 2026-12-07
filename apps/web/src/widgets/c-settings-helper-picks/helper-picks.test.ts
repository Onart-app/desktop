import { afterEach, describe, expect, it, vi } from 'vitest';

import { useHelperPicks } from '../../entities/helpers/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { SettingsSetInput } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
});

/** The picks' acts over a client whose `settings.set` is the given function. */
function picks(set: (input: SettingsSetInput) => Promise<unknown>) {
  const base = makeFakeStudio().client as unknown as { settings: Record<string, unknown> };
  const client = { ...base, settings: { ...base.settings, set } } as unknown as StudioClient;
  const mounted = mountHooks(client, () => useHelperPicks());
  opened.push(mounted);
  return mounted.api;
}

describe('a pick in a cell', () => {
  it('is one settings.set of the kind file, always written; the grid is its own key', async () => {
    const set = vi.fn(() => Promise.resolve({}));
    const acts = picks(set);

    expect(await acts.pick('upscaler', 'RealESRGAN_x4plus.pth', 'Real-ESRGAN')).toBe(true);
    expect(set).toHaveBeenLastCalledWith({ helpers: { upscaler: 'RealESRGAN_x4plus.pth' } });

    await acts.pick('cutout', 'ckpt_base.pth', 'InSPyReNet');
    expect(set).toHaveBeenLastCalledWith({ helpers: { cutout: 'ckpt_base.pth' } });

    await acts.setDegrid('off');
    expect(set).toHaveBeenLastCalledWith({ helpers: { degrid: 'off' } });
    expect(set).toHaveBeenCalledTimes(3);
  });

  it('says it was refused and changes nothing else', async () => {
    const acts = picks(() => Promise.reject(new Error('refused')));
    expect(await acts.pick('upscaler', 'a.pth', 'A')).toBe(false);
  });
});
