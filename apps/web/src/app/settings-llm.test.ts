import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { until } from '../testing/until.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeLlmStudio } from '../testing/llm-studio.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import {
  cleanupApps,
  find,
  onPage,
  openApp,
  pressOnFocus,
  setWidth,
  settingsReady,
} from './settings-harness.ts';

import type { LlmStudio } from '../testing/llm-studio.ts';
import type { Mounted } from './settings-harness.ts';

beforeEach(() => {
  stubScrollArea();
  setWidth(1440);
});
afterEach(() => {
  cleanupApps();
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

/** «Хмарні моделі», open on its groups: the assistant's servers, its one server checked. */
async function open(studio: LlmStudio = fakeLlmStudio()): Promise<Mounted<LlmStudio>> {
  const m = await openApp('/settings/cloud', studio);
  await settingsReady();
  await until(() => {
    expect(find('[data-testid="conn-llm-1"]')).not.toBeNull();
  });
  return m;
}

/** The page of the one server, open from its row. */
async function openServer(studio: LlmStudio = fakeLlmStudio()): Promise<Mounted<LlmStudio>> {
  const m = await open(studio);
  click(onPage('[data-testid="conn-llm-1"]'));
  await until(() => {
    expect(find('[data-testid="server-key"]')).not.toBeNull();
  });
  return m;
}

const input = (testid: string): HTMLInputElement =>
  onPage(`[data-testid="${testid}"] input`) as HTMLInputElement;

/** Types into a field and leaves it, as the user does. */
function typeAndLeave(field: HTMLInputElement, value: string): void {
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.blur();
}

/** A fake whose one server holds a key. */
const keyed = (): LlmStudio => {
  const studio = fakeLlmStudio();
  const { llm } = studio.settings;
  studio.settings = {
    ...studio.settings,
    llm: {
      ...llm,
      apiKeySet: true,
      servers: (llm.servers ?? []).map((one) => ({ ...one, keySet: true })),
    },
  };
  return studio;
};

describe('the model', () => {
  it('is chosen by itself when the server lists exactly one, and sends nothing else', async () => {
    const studio = fakeLlmStudio();
    studio.test = { ok: true, models: ['solo'] };
    await open(studio);
    await until(() => {
      expect(studio.sets).toEqual([{ model: 'solo' }]);
    });
  });

  it('is left alone when the server lists several', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    expect(studio.sets).toEqual([]);
  });
});

describe('the API key of a server', () => {
  it('is written on blur as that server’s key, never shown, and then reads «задано»', async () => {
    const studio = fakeLlmStudio();
    await openServer(studio);
    typeAndLeave(input('server-key'), 'sk-secret-1');
    await until(() => {
      expect(studio.sets).toEqual([{ serverKey: { id: 'llm-1', key: 'sk-secret-1' } }]);
      expect(input('server-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keySet);
    });
    expect(input('server-key').value).toBe('');
    // the key is nowhere on the page: not in its text, not in any attribute
    const attributes = [...document.body.querySelectorAll('*')].flatMap((element) =>
      element.getAttributeNames().map((name) => element.getAttribute(name) ?? ''),
    );
    expect([document.body.textContent, ...attributes].join('\n')).not.toContain('sk-secret-1');
  });

  it('a key the server refuses reads «Ключ не підійшов» beside the field, and the page keeps no copy of it', async () => {
    const studio = fakeLlmStudio();
    await openServer(studio);
    studio.failNextSet({ message: 'The server refused the key' });
    typeAndLeave(input('server-key'), 'sk-refused');
    await until(() => {
      expect(onPage('[data-testid="server-key-refused"]').textContent).toBe(
        w().web.widgets.cSettingsCloud.keyRefused,
      );
    });
    expect(document.body.textContent).not.toContain('sk-refused');
  });

  it('replacing a key says so, and «Скасувати» puts the old one back', async () => {
    const studio = keyed();
    await openServer(studio);
    typeAndLeave(input('server-key'), 'sk-new');
    await until(() => {
      expect(studio.sets).toEqual([{ serverKey: { id: 'llm-1', key: 'sk-new' } }]);
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsCloud.keyReplaced);
    });
    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(studio.sets).toEqual([
        { serverKey: { id: 'llm-1', key: 'sk-new' } },
        { restoreApiKey: true },
      ]);
    });
    expect(input('server-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keySet);
  });

  it('forgetting a key toasts «Ключ забрано» and «Скасувати» restores it', async () => {
    const studio = keyed();
    await openServer(studio);
    click(onPage('[data-testid="server-key-drop"]'));
    await until(() => {
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsCloud.keyDropped);
      expect(input('server-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keyNone);
    });
    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(studio.sets).toEqual([
        { serverKey: { id: 'llm-1', key: '' } },
        { restoreApiKey: true },
      ]);
      expect(input('server-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keySet);
    });
  });

  it('Esc takes a typed key back without leaving the page or closing the window', async () => {
    const studio = fakeLlmStudio();
    const m = await openServer(studio);
    const field = input('server-key');
    field.focus();
    field.value = 'sk-half';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => {
      expect(find('[data-testid="server-key-eye"]')).not.toBeNull();
    });
    expect(pressOnFocus('Escape').defaultPrevented).toBe(true);
    await until(() => {
      expect(field.value).toBe('');
    });
    expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    expect(find('[data-testid="server-key"]')).not.toBeNull();
    expect(studio.sets).toEqual([]);
  });
});
