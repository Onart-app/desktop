import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { qwenInfo } from '../../testing/fake-models.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountPanel } from './test-harness.ts';

import type { StudioClient } from '../../shared/api/index.ts';

afterEach(cleanUp);

const rows = (): string[] =>
  [...document.body.querySelectorAll('[data-menu-value]')].map(
    (row) => row.getAttribute('data-menu-value') ?? '',
  );

describe('the search of the «Модель» menu', () => {
  it('narrows the rows by what is typed and asks the studio nothing', async () => {
    const studio = fakeParamsStudio();
    studio.models = [
      qwenInfo(),
      ...Array.from({ length: 13 }, (_, index) => ({
        ...qwenInfo(),
        id: `model-${String(index)}`,
        name: index === 4 ? 'FLUX.1 Kontext' : `Draw ${String(index)}`,
      })),
    ];
    let calls = 0;
    // every procedure the panel could call counts from here on
    const counted = new Proxy(studio.client, {
      get: (client, group: string) =>
        new Proxy(client[group as keyof StudioClient], {
          get: (procedures, name) => {
            const procedure: unknown = Reflect.get(procedures, name);
            return typeof procedure === 'function'
              ? (...args: unknown[]) => {
                  calls += 1;
                  return (procedure as (...input: unknown[]) => unknown)(...args);
                }
              : procedure;
          },
        }),
    });
    const { wrapper } = mountPanel({ client: counted });
    await until(() => {
      expect(wrapper.find('[aria-haspopup="menu"]').exists()).toBe(true);
    });
    await flushPromises();

    (wrapper.find('[aria-haspopup="menu"]').element as HTMLElement).click();
    await until(() => {
      expect(document.body.querySelector('[data-testid="model-search"]')).not.toBeNull();
    });
    calls = 0;
    const input = document.body.querySelector<HTMLInputElement>('[data-testid="model-search"]');
    if (input === null) {
      throw new Error('no search');
    }
    input.value = 'kontext';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    await until(() => {
      expect(rows().filter((row) => row.startsWith('model-'))).toEqual(['model-4']);
    });
    expect(calls).toBe(0);
  });
});
