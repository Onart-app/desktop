import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { until } from '../testing/until.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeLlmStudio } from '../testing/llm-studio.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import {
  atStudio,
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

/** «Хмарні моделі», open and checked once: the assistant's server block. */
async function open(studio: LlmStudio = fakeLlmStudio()): Promise<Mounted<LlmStudio>> {
  const m = await openApp('/settings/cloud', studio);
  await settingsReady();
  await until(() => {
    expect(find('[data-testid="llm-external"]')).not.toBeNull();
  });
  await status('Зʼєднано');
  return m;
}

const mark = (testid: string): string =>
  onPage(`[data-testid="${testid}"]`).getAttribute('aria-label') ?? '';
const status = (expected: string): Promise<void> =>
  until(() => {
    expect(mark('llm-status')).toContain(expected);
  });
const input = (testid: string): HTMLInputElement =>
  onPage(`[data-testid="${testid}"] input`) as HTMLInputElement;

/** Leaves a field: its `focusout` bubbles to the cell, where the section listens. */
const leave = (field: HTMLInputElement): void => {
  field.blur();
};

/** Types into a field and leaves it, as the user does. */
function typeAndLeave(field: HTMLInputElement, value: string): void {
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  leave(field);
}

describe('the assistant’s server in «Хмарні моделі»', () => {
  it('names the model when the server has one, and says «Немає зʼєднання» when the server is down', async () => {
    const studio = fakeLlmStudio();
    studio.test = { ok: true, models: ['solo'] };
    await open(studio);
    expect(mark('llm-status')).toBe(w().web.entities.llm.checkLine.only('solo'));
    studio.test = { ok: false, error: 'The LLM server cannot be reached: connection refused' };
    click(onPage('[data-testid="llm-connect"]'));
    await status('Немає зʼєднання');
    // the server's English words are never shown
    expect(document.body.textContent).not.toContain('connection refused');
    expect(studio.tests()).toBe(2);
  });
});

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

describe('the server address', () => {
  it('commits on blur, shows the normalised address and checks the new server', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    typeAndLeave(input('llm-url'), '  http://192.168.1.5:8080/v1/ ');
    await until(() => {
      expect(studio.sets).toEqual([{ baseUrl: 'http://192.168.1.5:8080/v1/' }]);
      expect(input('llm-url').value).toBe('http://192.168.1.5:8080/v1');
      expect(studio.tests()).toBe(2);
    });
  });

  it('shows «Невірна адреса» for a text the contract refuses, keeps the text, and Esc takes the edit back before it closes the window', async () => {
    const studio = fakeLlmStudio();
    const m = await open(studio);
    typeAndLeave(input('llm-url'), 'localhost:8080');
    await until(() => {
      expect(mark('llm-url-error')).toBe(w().web.widgets.cSettingsCloud.badAddress);
    });
    // the contract's check ran in the card: no request went out (no 400 in the console)
    expect(studio.sets).toHaveLength(0);
    expect(document.body.textContent).not.toContain('expected an http(s)');
    expect(input('llm-url').value).toBe('localhost:8080');

    input('llm-url').focus();
    const esc = pressOnFocus('Escape');
    expect(esc.defaultPrevented).toBe(true);
    await until(() => {
      expect(input('llm-url').value).toBe('http://127.0.0.1:8080/v1');
      expect(find('[data-testid="llm-url-error"]')).toBeNull();
    });
    expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    // nothing left to take back: the next Esc closes the window
    pressOnFocus('Escape');
    await atStudio(m);
  });

  it('toasts a failed call instead of calling the address wrong', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    studio.failNextSet({ message: 'config.json would be invalid', code: 'INTERNAL' });
    typeAndLeave(input('llm-url'), 'http://x:1/v1');
    await until(() => {
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsCloud.urlNotSaved);
    });
    expect(find('[data-testid="llm-url-error"]')).toBeNull();
    expect(document.body.textContent).not.toContain('config.json');
  });

  it('commits neither the address nor the key when the window loses focus (Alt+Tab)', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    typeAndLeave(input('llm-url'), 'http://10.0.0.');
    typeAndLeave(input('llm-key'), 'sk-hal');
    await new Promise((resolve) => setTimeout(resolve, 20));
    hasFocus.mockRestore();
    expect(studio.sets).toEqual([]);
    expect(find('[data-testid="llm-url-error"]')).toBeNull();
    expect(input('llm-key').value).toBe('sk-hal');
  });

  it('follows an address changed elsewhere and checks that server', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    studio.settings = {
      ...studio.settings,
      llm: { ...studio.settings.llm, baseUrl: 'http://10.1.1.1:9000/v1' },
    };
    studio.emitChanged();
    await until(() => {
      expect(input('llm-url').value).toBe('http://10.1.1.1:9000/v1');
      expect(studio.tests()).toBe(2);
    });
  });
});

describe('the API key', () => {
  it('is written on blur, never shown, and then reads «задано»', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    typeAndLeave(input('llm-key'), 'sk-secret-1');
    await until(() => {
      expect(studio.sets).toEqual([{ apiKey: 'sk-secret-1' }]);
      expect(input('llm-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keySet);
    });
    expect(input('llm-key').value).toBe('');
    // the key is nowhere on the page: not in its text, not in any attribute
    const attributes = [...document.body.querySelectorAll('*')].flatMap((element) =>
      element.getAttributeNames().map((name) => element.getAttribute(name) ?? ''),
    );
    expect([document.body.textContent, ...attributes].join('\n')).not.toContain('sk-secret-1');
    expect(onPage('[data-testid="llm-key-drop"]').getAttribute('aria-label')).toBe(
      w().web.widgets.cSettingsCloud.forgetKey,
    );
    // a key changes what the server accepts: the connection is checked again
    expect(studio.tests()).toBe(2);
  });

  it('replacing a key says so, checks the connection again, and «Скасувати» puts the old one back', async () => {
    const studio = fakeLlmStudio();
    studio.settings = { ...studio.settings, llm: { ...studio.settings.llm, apiKeySet: true } };
    await open(studio);
    typeAndLeave(input('llm-key'), 'sk-new');
    await until(() => {
      expect(studio.sets).toEqual([{ apiKey: 'sk-new' }]);
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsCloud.keyReplaced);
      expect(studio.tests()).toBe(2);
    });
    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(studio.sets).toEqual([{ apiKey: 'sk-new' }, { restoreApiKey: true }]);
      expect(studio.tests()).toBe(3);
    });
    expect(input('llm-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keySet);
  });

  it('forgetting a key toasts «Ключ забрано» and «Скасувати» restores it', async () => {
    const studio = fakeLlmStudio();
    studio.settings = { ...studio.settings, llm: { ...studio.settings.llm, apiKeySet: true } };
    await open(studio);
    click(onPage('[data-testid="llm-key-drop"]'));
    await until(() => {
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsCloud.keyDropped);
      expect(input('llm-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keyNone);
    });
    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(studio.sets).toEqual([{ apiKey: '' }, { restoreApiKey: true }]);
      expect(input('llm-key').placeholder).toBe(w().web.widgets.cSettingsCloud.keySet);
    });
  });

  it('does not send an empty draft, and Esc takes a typed key back without closing the window', async () => {
    const studio = fakeLlmStudio();
    const m = await open(studio);
    const field = input('llm-key');
    field.focus();
    leave(field);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.sets).toEqual([]);

    field.focus();
    field.value = 'sk-half';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    // the field has taken the text in (it reads as filled) before Esc comes
    await until(() => {
      expect(find('[data-testid="llm-key"].c-field_filled')).not.toBeNull();
    });
    expect(find('[data-testid="llm-key-drop"]')).toBeNull();
    expect(pressOnFocus('Escape').defaultPrevented).toBe(true);
    await until(() => {
      expect(field.value).toBe('');
    });
    expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    expect(studio.sets).toEqual([]);
  });
});

describe('«Підключитися»', () => {
  it('only connects: it sends the edit not sent yet, checks the server, and writes no source', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    const field = input('llm-url');
    field.focus();
    field.value = 'http://10.0.0.7:8080/v1';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    click(onPage('[data-testid="llm-connect"]'));
    await until(() => {
      expect(studio.sets).toEqual([{ baseUrl: 'http://10.0.0.7:8080/v1' }]);
      expect(studio.tests()).toBeGreaterThanOrEqual(2);
    });
    expect(find('[data-testid="llm-disconnect"]')).toBeNull();
    expect(studio.sets.some((patch) => 'source' in patch)).toBe(false);
  });

  it('says a repeated failure in a toast, as the status line no longer changes', async () => {
    const studio = fakeLlmStudio();
    await open(studio);
    studio.test = { ok: false, error: 'refused' };
    click(onPage('[data-testid="llm-connect"]'));
    await status('Немає зʼєднання');
    expect(document.querySelector('.c-toast')).toBeNull();
    click(onPage('[data-testid="llm-connect"]'));
    await until(() => {
      expect(document.querySelector('.c-toast')).not.toBeNull();
    });
  });
});
