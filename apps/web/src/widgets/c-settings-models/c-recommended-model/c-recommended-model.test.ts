import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h } from 'vue';

import { createStudioQueries, provideStudioApi } from '../../../shared/api/index.ts';
import { demoCatalog } from '../../../testing/diffusion-catalog.ts';
import { fakeModelsStudio } from '../../../testing/models-studio.ts';
import { until } from '../../../testing/until.ts';
import CRecommendedModel from './index.vue';

import type { App } from 'vue';

const MODEL = 'qwen-image-2.1';
let app: App | undefined;

afterEach(() => {
  app?.unmount();
  document.body.replaceChildren();
  app = undefined;
});

/** The starter row mounted over a studio whose catalog marks Qwen-Image 2.1 as the pick for this PC. */
function mountRow() {
  const studio = fakeModelsStudio();
  studio.catalog = demoCatalog();
  const meta = studio.catalog.entries.find((one) => one.id === MODEL);
  Object.assign(meta ?? {}, { suggested: true, starter: true });
  const { client } = studio.gallery.studio;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  app = createApp({ render: () => h(CRecommendedModel, { phone: false }) });
  app.use(createPinia()).use(VueQueryPlugin, { queryClient });
  provideStudioApi(app, { client, orpc: createStudioQueries(client) });
  const root = document.createElement('div');
  document.body.append(root);
  app.mount(root);
  return studio;
}

const press = (): HTMLElement | null =>
  document.querySelector('[data-testid="recommended-model-download"]');

describe('the first run offers the image model', () => {
  it('shows the pick with its licence and downloads the model whole, once, only on a press', async () => {
    const studio = mountRow();
    await until(() => {
      expect(press()).not.toBeNull();
    });
    expect(document.querySelector('[data-testid="recommended-model-license"]')).not.toBeNull();
    expect(studio.downloads, 'showing the row downloads nothing').toEqual([]);
    press()?.click();
    await until(() => {
      expect(studio.downloads).toEqual([{ targets: [MODEL] }]);
    });
  });
});
