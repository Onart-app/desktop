import {
  DEFAULT_CLOUD_SETTINGS,
  REMOTE_PROVIDER_FACTS,
  REMOTE_PROVIDER_IDS,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { resetTooltipState } from '../shared/ui/index.ts';
import { fakeCloudStudio } from '../testing/cloud-studio.ts';
import { until } from '../testing/until.ts';
import { find, onPage, openSectionAt, setHost, useSectionHarness } from './settings-harness.ts';

useSectionHarness({ before: resetTooltipState });

const open = () => openSectionAt('/settings/cloud', 'image-servers', fakeCloudStudio());
type Studio = Awaited<ReturnType<typeof open>>['studio'];
const row = (id: string): HTMLElement | null => find(`[data-testid="conn-${id}"]`);

/** Types into the field under `selector` and leaves it, as the user does. */
function typeInto(selector: string, value: string): void {
  const input = onPage(`${selector} input`) as HTMLInputElement;
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.blur();
}

/** Opens «Новий сервіс» and picks the type `id`. */
async function pick(id: string): Promise<void> {
  onPage('[data-testid="image-type"]').click();
  await until(() => {
    expect(find(`[data-menu-value="${id}"]`)).not.toBeNull();
  });
  onPage(`[data-menu-value="${id}"]`).click();
}

/** Picks fal, stores its key and waits for its row to stand in the list. */
async function connectFal(studio: Studio): Promise<void> {
  await pick('fal');
  await until(() => {
    expect(find('[data-testid="image-key-link"]')).not.toBeNull();
  });
  typeInto('[data-testid="image-key"]', 'fal-key-1');
  await until(() => {
    expect(row('fal')).not.toBeNull();
  });
  expect(studio.cloudSets).toEqual([{ keys: { fal: 'fal-key-1' } }]);
}

describe('the image servers of «Хмарні моделі»', () => {
  it('lists in «Новий сервіс» the built types of the table and nothing else', async () => {
    await open();
    onPage('[data-testid="image-type"]').click();
    await until(() => {
      expect(
        [...document.body.querySelectorAll('[data-menu-value]')].map((one) =>
          one.getAttribute('data-menu-value'),
        ),
      ).toEqual([...REMOTE_PROVIDER_IDS]);
    });
  });

  it('adds a service’s row when its key is saved and moves the add row on to the next service not connected', async () => {
    const { studio } = await open();
    await connectFal(studio);
    await until(() => {
      expect(onPage('[data-testid="image-key-link"]').getAttribute('href')).toBe(
        REMOTE_PROVIDER_FACTS.openrouter.keyPage,
      );
    });
    expect((onPage('[data-testid="image-key"] input') as HTMLInputElement).value).toBe('');
  });

  it('opens the page of a connected service picked in «Новий сервіс», and its switch «У меню «Модель»» moves the models there', async () => {
    const { studio } = await open();
    await connectFal(studio);
    await pick('openrouter');
    typeInto('[data-testid="image-key"]', 'or-key-1');
    await until(() => {
      expect(row('openrouter')).not.toBeNull();
    });
    // a type's first key chose it: «Модель» lists OpenRouter's models alone
    expect(studio.settings.cloud?.active).toBe('openrouter');

    await pick('fal');
    await until(() => {
      expect(find('[data-testid="service-in-menu"]')).not.toBeNull();
    });
    onPage('[data-testid="service-in-menu"]').click();
    await until(() => {
      expect(studio.settings.cloud?.active).toBe('fal');
    });
    expect(studio.cloudSets.at(-1)).toEqual({ active: 'fal' });
  });

  it('links «Де взяти ключ» to the picked type’s key page in a new tab, and gives the line to a refused key until it is edited', async () => {
    const { studio } = await open();
    await pick('replicate');
    await until(() => {
      expect(find('[data-testid="image-key-link"]')).not.toBeNull();
    });
    const link = onPage('[data-testid="image-key-link"]');
    expect(link.getAttribute('href')).toBe(REMOTE_PROVIDER_FACTS.replicate.keyPage);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(studio.cloudSets).toEqual([]);

    studio.refuseNextKey();
    typeInto('[data-testid="image-key"]', 'wrong');
    await until(() => {
      expect(find('[data-testid="image-key-refused"]')).not.toBeNull();
    });
    expect(row('replicate')).toBeNull();
    onPage('[data-testid="image-key"] input').dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => {
      expect(find('[data-testid="image-key-link"]')).not.toBeNull();
    });
  });

  it('forgets the key by one settings.set from the service’s page, and its row leaves the list', async () => {
    const { studio } = await open();
    await connectFal(studio);
    onPage('[data-testid="conn-fal"]').click();
    await until(() => {
      expect(find('[data-testid="service-remove"]')).not.toBeNull();
    });
    onPage('[data-testid="service-remove"]').click();
    await until(() => {
      expect(find('[data-testid="image-servers"]')).not.toBeNull();
    });
    expect(row('fal')).toBeNull();
    expect(studio.cloudSets.slice(1)).toEqual([{ keys: { fal: '' } }]);
  });

  it('shows another device without the right the rows as facts: no add row, no act, no page', async () => {
    const studio = fakeCloudStudio();
    const cloud = studio.settings.cloud ?? DEFAULT_CLOUD_SETTINGS;
    studio.settings = {
      ...studio.settings,
      cloud: {
        ...cloud,
        providers: cloud.providers.map((one) =>
          one.id === 'fal' ? { ...one, keySet: true } : one,
        ),
        active: 'fal',
      },
    };
    setHost('http://192.168.1.20:9240/app/');
    await openSectionAt('/settings/cloud', 'image-servers', studio);
    expect(find('[data-testid="image-type"]')).toBeNull();
    expect(find('[data-testid="assistant-address"]')).toBeNull();
    expect(find('[data-testid="assistant-connect"]')).toBeNull();
    expect(onPage('[data-testid="conn-fal"]').hasAttribute('disabled')).toBe(true);
  });

  it('sends the monthly limit once when its field is left, refuses a text that is no sum, and takes the limit away when it is emptied', async () => {
    const { studio } = await open();
    await connectFal(studio);
    const typeLimit = (value: string): void => {
      typeInto('[data-testid="cloud-limit"]', value);
    };

    typeLimit('abc');
    await until(() => {
      expect(find('[data-testid="cloud-limit-refused"]')).not.toBeNull();
    });
    expect(studio.cloudSets.slice(1)).toEqual([]);

    typeLimit('7,5');
    await until(() => {
      expect(studio.cloudSets.slice(1)).toEqual([{ limit: 7.5 }]);
    });
    await until(() => {
      expect(onPage('[data-testid="cloud-spent"]').textContent).toContain('7.5');
    });

    typeLimit('');
    await until(() => {
      expect(studio.cloudSets.slice(1)).toEqual([{ limit: 7.5 }, { limit: null }]);
    });
  });
});

/** «Новий сервіс» on the protocol «OpenAI-сумісний API», its address and key typed. */
async function typeProtocol(key: string): Promise<Studio> {
  const { studio } = await open();
  await pick('openai-compatible');
  await until(() => {
    expect(find('[data-testid="image-address"]')).not.toBeNull();
  });
  typeInto('[data-testid="image-address"]', 'http://127.0.0.1:8080/v1');
  typeInto('[data-testid="image-key"]', key);
  await until(() => {
    expect(onPage('[data-testid="image-connect"]').hasAttribute('disabled')).toBe(false);
  });
  onPage('[data-testid="image-connect"]').click();
  return studio;
}

describe('a connection of the protocol «OpenAI-сумісний API»', () => {
  it('stores the connection with one settings.set when the check answers and opens its page with the 42 models, eight shown and «Ще 34»', async () => {
    const studio = await typeProtocol('service-key');
    await until(() => {
      expect(find('[data-testid="cloud-connection"]')).not.toBeNull();
    });
    expect(studio.cloudSets).toEqual([
      {
        connect: {
          type: 'openai-compatible',
          address: 'http://127.0.0.1:8080/v1',
          key: 'service-key',
        },
      },
    ]);
    await until(() => {
      expect(document.body.querySelectorAll('[data-testid^="connection-model-"]')).toHaveLength(8);
    });
    expect(onPage('[data-testid="connection-more"]').textContent).toContain('34');
  });

  it('keeps nothing and says «Ключ не підійшов» on the row when the service refuses the key', async () => {
    const studio = fakeCloudStudio();
    studio.refuseNextKey();
    await openSectionAt('/settings/cloud', 'image-servers', studio);
    await pick('openai-compatible');
    await until(() => {
      expect(find('[data-testid="image-address"]')).not.toBeNull();
    });
    typeInto('[data-testid="image-address"]', 'http://127.0.0.1:8080/v1');
    typeInto('[data-testid="image-key"]', 'wrong');
    await until(() => {
      expect(onPage('[data-testid="image-connect"]').hasAttribute('disabled')).toBe(false);
    });
    onPage('[data-testid="image-connect"]').click();

    await until(() => {
      expect(find('[data-testid="image-key-refused"]')?.textContent).toContain(
        w().web.widgets.cSettingsCloud.keyRefused,
      );
    });
    expect(studio.settings.cloud?.connections).toEqual([]);
    expect(find('[data-testid="cloud-connection"]')).toBeNull();
  });

  it('stores each pick at once as one settings.set of the connection’s models', async () => {
    const studio = await typeProtocol('service-key');
    await until(() => {
      expect(find('[data-testid="connection-model-model-2"]')).not.toBeNull();
    });

    onPage('[data-testid="connection-model-model-2"]').click();

    await until(() => {
      expect(studio.cloudSets.at(-1)).toEqual({
        connectionModels: { id: 'openai-compatible-1', models: ['model-2'] },
      });
    });
  });
});

describe('the assistant’s servers of «Хмарні моделі»', () => {
  it('keeps nothing when a server does not answer «Підключити», and says why on the add row', async () => {
    const { studio } = await open();
    expect(onPage('[data-testid="assistant-connect"]').hasAttribute('disabled')).toBe(true);
    studio.downNext();
    typeInto('[data-testid="assistant-address"]', 'http://192.168.1.40:8080/v1');
    await until(() => {
      expect(onPage('[data-testid="assistant-connect"]').hasAttribute('disabled')).toBe(false);
    });
    onPage('[data-testid="assistant-connect"]').click();

    await until(() => {
      expect(find('[data-testid="assistant-key-refused"]')?.textContent).toContain(
        w().web.widgets.cSettingsCloud.serviceUnreachable,
      );
    });
    expect(studio.settings.llm.servers ?? []).toEqual([]);
    expect(find('[data-testid="server-detail-title"]')).toBeNull();
  });

  it('pins the server the assistant runs on, and the pin moves to a second one chosen on its page', async () => {
    const { studio } = await open();
    studio.serverModels = { 'llm-1': ['qwen/qwen3-32b'], 'llm-2': ['gemma-4'] };
    const connect = async (address: string): Promise<void> => {
      typeInto('[data-testid="assistant-address"]', address);
      await until(() => {
        expect(onPage('[data-testid="assistant-connect"]').hasAttribute('disabled')).toBe(false);
      });
      onPage('[data-testid="assistant-connect"]').click();
      // a server that answers opens its page; «Назад» comes back to the groups
      await until(() => {
        expect(find('[data-testid="server-in-use"]')).not.toBeNull();
      });
    };
    const pinned = (): (string | null)[] =>
      [...document.body.querySelectorAll('[data-testid$="-state"][data-state="in-use"]')]
        .map((mark) => mark.getAttribute('data-testid'))
        .filter((id) => id?.startsWith('conn-llm-') === true);

    await connect('https://openrouter.ai/api/v1');
    onPage('[data-server-back]').click();
    await until(() => {
      expect(pinned()).toEqual(['conn-llm-1-state']);
    });

    await connect('http://192.168.1.40:8080/v1');
    onPage('[data-testid="server-in-use"]').click();
    await until(() => {
      expect(studio.settings.llm.active).toBe('llm-2');
    });
    expect(studio.llmSets.at(-1)).toEqual({ active: 'llm-2' });
    onPage('[data-server-back]').click();
    await until(() => {
      expect(pinned()).toEqual(['conn-llm-2-state']);
    });
  });
});
