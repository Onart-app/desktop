import { REMOTE_PROVIDER_FACTS, REMOTE_PROVIDER_IDS } from '@onart/contracts';
import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { resetTooltipState, TOOLTIP_DELAY_MS } from '../shared/ui/index.ts';
import { fakeCloudStudio } from '../testing/cloud-studio.ts';
import { until } from '../testing/until.ts';
import { find, onPage, openSectionAt, setHost, useSectionHarness } from './settings-harness.ts';

useSectionHarness({ before: resetTooltipState });

const open = () => openSectionAt('/settings/cloud', 'diffusion-server', fakeCloudStudio());
const field = (): HTMLInputElement =>
  onPage('[data-testid="cloud-fal-key"] input') as HTMLInputElement;
const connected = (): boolean => find('[data-testid="cloud-fal-row"]') !== null;

/** Types into the key field and leaves it, as the user does. */
function typeAndLeave(value: string): void {
  const input = field();
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.blur();
}

/** Stores fal's key and waits for its connection to stand in the list. */
async function connectFal(studio: Awaited<ReturnType<typeof open>>['studio']): Promise<void> {
  typeAndLeave('fal-key-1');
  await until(() => {
    expect(connected()).toBe(true);
  });
  expect(studio.cloudSets).toEqual([{ keys: { fal: 'fal-key-1' } }]);
}

describe('the connection types and connections of «Хмарні моделі»', () => {
  it('lists in the selector’s menu the built types of the table and nothing else', async () => {
    await open();
    onPage('[data-testid="cloud-type"]').click();
    await until(() => {
      expect(
        [...document.body.querySelectorAll('[data-menu-value]')].map((row) =>
          row.getAttribute('data-menu-value'),
        ),
      ).toEqual([...REMOTE_PROVIDER_IDS]);
    });
  });

  it('adds the connection to the list when a key is saved, clears the field, and offers a remove act with no switch', async () => {
    const { studio } = await open();
    expect(connected()).toBe(false);

    await connectFal(studio);

    expect(field().value).toBe('');
    expect(onPage('[data-testid="cloud-fal-remove"]')).not.toBeNull();
    expect(find('[data-testid="cloud-fal-switch"]')).toBeNull();
  });

  it('stores a connected type as the active one when it is picked, and sends nothing for a type with no key', async () => {
    const { studio } = await open();
    const pick = async (id: string): Promise<void> => {
      onPage('[data-testid="cloud-type"]').click();
      await until(() => {
        expect(find(`[data-menu-value="${id}"]`)).not.toBeNull();
      });
      onPage(`[data-menu-value="${id}"]`).click();
    };
    await connectFal(studio);

    await pick('openrouter');
    await until(() => {
      expect(find('[data-testid="cloud-openrouter-key"] input')).not.toBeNull();
    });
    // a type with no key only opens its key field
    expect(studio.cloudSets).toHaveLength(1);
    const input = onPage('[data-testid="cloud-openrouter-key"] input') as HTMLInputElement;
    input.focus();
    input.value = 'or-key-1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    await until(() => {
      expect(studio.settings.cloud?.active).toBe('openrouter');
    });

    await pick('fal');
    await until(() => {
      expect(studio.settings.cloud?.active).toBe('fal');
    });
    expect(studio.cloudSets.at(-1)).toEqual({ active: 'fal' });
    expect(studio.settings.cloud?.providers.filter((row) => row.keySet)).toHaveLength(2);
  });

  it('stands Replicate in the selector with its token field and the link to its token page, sending nothing until a token is saved', async () => {
    const { studio } = await open();
    onPage('[data-testid="cloud-type"]').click();
    await until(() => {
      expect(find('[data-menu-value="replicate"]')).not.toBeNull();
    });
    onPage('[data-menu-value="replicate"]').click();

    await until(() => {
      expect(find('[data-testid="cloud-replicate-key"] input')).not.toBeNull();
    });
    expect(onPage('[data-testid="cloud-replicate-key-link"]').getAttribute('href')).toBe(
      REMOTE_PROVIDER_FACTS.replicate.keyPage,
    );
    expect(studio.cloudSets).toEqual([]);
  });

  it('stands Higgsfield in the selector with its key field and the link to its console, sending nothing until a key is saved', async () => {
    const { studio } = await open();
    onPage('[data-testid="cloud-type"]').click();
    await until(() => {
      expect(find('[data-menu-value="higgsfield"]')).not.toBeNull();
    });
    onPage('[data-menu-value="higgsfield"]').click();

    await until(() => {
      expect(find('[data-testid="cloud-higgsfield-key"] input')).not.toBeNull();
    });
    expect(onPage('[data-testid="cloud-higgsfield-key-link"]').getAttribute('href')).toBe(
      REMOTE_PROVIDER_FACTS.higgsfield.keyPage,
    );
    expect(studio.cloudSets).toEqual([]);
  });

  it('deletes the key by one settings.set when the remove act is pressed, and the connection leaves the list', async () => {
    const { studio } = await open();
    await connectFal(studio);

    onPage('[data-testid="cloud-fal-remove"]').click();

    await until(() => {
      expect(connected()).toBe(false);
    });
    expect(studio.cloudSets.slice(1)).toEqual([{ keys: { fal: '' } }]);
  });

  it('says what the provider brings in the tooltip of its name', async () => {
    const { studio } = await open();
    await connectFal(studio);
    const name = onPage('[data-testid="cloud-fal-name"]');
    vi.useFakeTimers();
    // past the tooltip's «warm» window, so its delay is the full one
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS * 2);
    name.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(TOOLTIP_DELAY_MS);
    vi.useRealTimers();
    await until(() => {
      expect(find('[role="tooltip"]')?.textContent).toContain(
        w().web.widgets.cSettingsCloud.providerTips.fal,
      );
    });
  });

  it('links «Де взяти ключ» to the type’s key page in a new tab, and gives the line to a refused key until it is edited', async () => {
    const { studio } = await open();
    const link = onPage('[data-testid="cloud-fal-key-link"]');
    expect(link.getAttribute('href')).toBe(REMOTE_PROVIDER_FACTS.fal.keyPage);
    expect(link.getAttribute('target')).toBe('_blank');

    studio.refuseNextKey();
    typeAndLeave('wrong');
    await until(() => {
      expect(find('[data-testid="cloud-fal-key-refused"]')).not.toBeNull();
    });
    expect(connected()).toBe(false);
    expect(find('[data-testid="cloud-fal-key-link"]')).toBeNull();
    field().dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => {
      expect(find('[data-testid="cloud-fal-key-link"]')).not.toBeNull();
    });
  });

  it('shows another device without the right «Налаштування» the connections as facts, with no selector, field or act', async () => {
    setHost('http://192.168.1.20:9240/app/');
    await open();
    expect(find('[data-testid="cloud-type"]')).toBeNull();
    expect(find('[data-testid="cloud-fal-key"]')).toBeNull();
    expect(find('[data-testid="cloud-fal-key-link"]')).toBeNull();
    expect(find('[data-testid="cloud-fal-remove"]')).toBeNull();
  });

  it('sends the monthly limit once when its field is left, refuses a text that is no sum, and takes the limit away when it is emptied', async () => {
    const { studio } = await open();
    const limit = (): HTMLInputElement =>
      onPage('[data-testid="cloud-limit"] input') as HTMLInputElement;
    const typeLimit = (value: string): void => {
      limit().focus();
      limit().value = value;
      limit().dispatchEvent(new Event('input', { bubbles: true }));
      limit().blur();
    };

    typeLimit('abc');
    await until(() => {
      expect(find('[data-testid="cloud-limit-refused"]')).not.toBeNull();
    });
    expect(studio.cloudSets).toEqual([]);

    typeLimit('7,5');
    await until(() => {
      expect(studio.cloudSets).toEqual([{ limit: 7.5 }]);
    });
    await until(() => {
      expect(onPage('[data-testid="cloud-spent"]').textContent).toContain('7.5');
    });

    typeLimit('');
    await until(() => {
      expect(studio.cloudSets).toEqual([{ limit: 7.5 }, { limit: null }]);
    });
  });
});

/** The selector on the protocol «OpenAI-сумісний API», with its row of the address and the key. */
async function chooseProtocol(): Promise<Awaited<ReturnType<typeof open>>> {
  const opened = await open();
  onPage('[data-testid="cloud-type"]').click();
  await until(() => {
    expect(find('[data-menu-value="openai-compatible"]')).not.toBeNull();
  });
  onPage('[data-menu-value="openai-compatible"]').click();
  await until(() => {
    expect(find('[data-testid="cloud-address"]')).not.toBeNull();
  });
  return opened;
}

/** Types into the field under `selector` and leaves it. */
function typeInto(selector: string, value: string): void {
  const input = onPage(`${selector} input`) as HTMLInputElement;
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.blur();
}

describe('a connection of the protocol «OpenAI-сумісний API»', () => {
  it('stores the connection with one settings.set when the check answers and opens its page with the 42 models, eight shown and «Ще 34»', async () => {
    const { studio } = await chooseProtocol();

    typeInto('[data-testid="cloud-address"]', 'http://127.0.0.1:8080/v1');
    typeInto('[data-testid="cloud-connection-key"]', 'service-key');
    await until(() => {
      expect(onPage('[data-testid="cloud-connection-check"]').hasAttribute('disabled')).toBe(false);
    });
    onPage('[data-testid="cloud-connection-check"]').click();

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
    const { studio } = await chooseProtocol();
    studio.refuseNextKey();

    typeInto('[data-testid="cloud-address"]', 'http://127.0.0.1:8080/v1');
    typeInto('[data-testid="cloud-connection-key"]', 'wrong');
    await until(() => {
      expect(onPage('[data-testid="cloud-connection-check"]').hasAttribute('disabled')).toBe(false);
    });
    onPage('[data-testid="cloud-connection-check"]').click();

    await until(() => {
      expect(find('[data-testid="cloud-connection-refused"]')?.textContent).toContain(
        w().web.widgets.cSettingsCloud.keyRefused,
      );
    });
    expect(studio.settings.cloud?.connections).toEqual([]);
    expect(find('[data-testid="cloud-connection"]')).toBeNull();
  });

  it('stores each pick at once as one settings.set of the connection’s models', async () => {
    const { studio } = await chooseProtocol();
    typeInto('[data-testid="cloud-address"]', 'http://127.0.0.1:8080/v1');
    typeInto('[data-testid="cloud-connection-key"]', 'service-key');
    await until(() => {
      expect(onPage('[data-testid="cloud-connection-check"]').hasAttribute('disabled')).toBe(false);
    });
    onPage('[data-testid="cloud-connection-check"]').click();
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
