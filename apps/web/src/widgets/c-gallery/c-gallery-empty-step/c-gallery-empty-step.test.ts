import { enableAutoUnmount, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

import { until } from '../../../testing/until.ts';
import { useFrameStore } from '../../../entities/frame/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { useEngineAct } from '../../../shared/lib/index.ts';
import { SETTINGS_ROUTE } from '../../../features/settings-nav/index.ts';
import CGalleryEmptyStep from './index.vue';

import type { FrameIntent } from '../../../entities/frame/index.ts';
import type { EmptyStep } from '../use-gallery-says.ts';

enableAutoUnmount(afterEach);

/** The step mounted over a router that has the settings route, with the intents the gallery sends heard. */
async function press(step: EmptyStep, tier?: 'none') {
  const pinia = createPinia();
  setActivePinia(pinia);
  useEngineAct().keep(tier);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { name: SETTINGS_ROUTE, path: '/settings/:section?', component: { template: '<div />' } },
    ],
  });
  await router.push('/');
  const heard: FrameIntent[] = [];
  useFrameStore().onIntent((intent) => heard.push(intent));
  const wrapper = mount(CGalleryEmptyStep, {
    props: { step },
    global: { plugins: [pinia, router] },
  });
  const button = wrapper.get('button');
  await button.trigger('click');
  return { button, heard, router };
}

describe('the empty project’s step', () => {
  it('names the model to install and asks the panel to fetch its files and generate', async () => {
    const { button, heard } = await press({
      kind: 'install',
      label: 'Install Qwen (12GB) and generate',
    });

    expect(button.text()).toBe('Install Qwen (12GB) and generate');
    expect(heard).toEqual([{ kind: 'install-model' }]);
  });

  it('opens the image models’ catalog when no model is chosen, and sends no intent', async () => {
    const { heard, router } = await press({ kind: 'models' });

    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('local-models');
    });
    expect(heard).toEqual([]);
  });

  it('offers «Підключити сервер», never the engine’s download, on a PC with no video card', async () => {
    const { button, router } = await press({ kind: 'engine' }, 'none');

    expect(button.text()).toBe(w().common.connectServer);
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('cloud');
    });
  });
});
