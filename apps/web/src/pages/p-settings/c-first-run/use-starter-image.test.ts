import { afterEach, describe, expect, it } from 'vitest';

import { demoCatalog } from '../../../testing/diffusion-catalog.ts';
import { mountHooks } from '../../../testing/hook-app.ts';
import { fakeModelsStudio } from '../../../testing/models-studio.ts';
import { until } from '../../../testing/until.ts';
import { useStarterImage } from './use-starter-image.ts';

import type { MountedHooks } from '../../../testing/hook-app.ts';

const MODEL = 'qwen-image-2.1';
let mounted: MountedHooks<ReturnType<typeof useStarterImage>> | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** The first run's image starter mounted over a studio whose catalog marks Qwen-Image 2.1 as the pick for this PC. */
function mountStarter() {
  const studio = fakeModelsStudio();
  studio.catalog = demoCatalog();
  const meta = studio.catalog.entries.find((one) => one.id === MODEL);
  Object.assign(meta ?? {}, { suggested: true, starter: true });
  mounted = mountHooks(studio.gallery.studio.client, () => useStarterImage());
  return studio;
}

describe('the first run offers the image model', () => {
  it('names the catalog’s pick with its size in bytes and queues the model whole, once, only on a press', async () => {
    const studio = mountStarter();
    await until(() => {
      expect(mounted?.api.image.value).not.toBeNull();
    });
    expect(mounted?.api.image.value?.state).toBe('missing');
    expect(mounted?.api.image.value?.bytes).toBeGreaterThan(0);
    expect(studio.downloads, 'showing the model downloads nothing').toEqual([]);
    await mounted?.api.start();
    expect(studio.downloads).toEqual([{ targets: [MODEL] }]);
  });

  it('takes the card’s threshold from the smallest need of the catalog', async () => {
    mountStarter();
    await until(() => {
      expect(mounted?.api.thresholdMb.value).not.toBeNull();
    });
    expect(mounted?.api.thresholdMb.value).toBeGreaterThan(0);
  });
});
