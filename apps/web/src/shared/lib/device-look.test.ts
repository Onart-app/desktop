import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { language, setLanguage } from '../i18n/index.ts';
import { until } from '../../testing/until.ts';
import {
  LOOK_KEY,
  WIZARD_SEEN_KEY,
  firstLook,
  lookAttributes,
  lookState,
  pickLook,
  spokenLanguage,
  startLook,
  storedLook,
} from './device-look.ts';

import type { LookShellBridge, ShellLookState } from './shell-bridge.ts';
import type { Look } from '@onart/contracts';

let stop: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(async () => {
  stop?.();
  stop = undefined;
  Reflect.deleteProperty(window, 'onartShell');
  await setLanguage('uk', ['uk-UA']);
});

const read = (): unknown => JSON.parse(localStorage.getItem(LOOK_KEY) ?? 'null');

describe('what a device reads before it chose', () => {
  it('is the defaults by device: an agent Ukrainian and dark, a device that used the studio Ukrainian and the system theme, any other the system', () => {
    expect(firstLook({ agent: true, usedBefore: true })).toEqual({ language: 'uk', theme: 'dark' });
    expect(firstLook({ agent: false, usedBefore: true })).toEqual({
      language: 'uk',
      theme: 'system',
    });
    expect(firstLook({ agent: false, usedBefore: false })).toEqual({
      language: 'system',
      theme: 'system',
    });
  });

  it('reads a broken stored value as none, so the defaults apply and are written again', async () => {
    expect(storedLook('{"language":"fr","theme":"dark"}')).toBeUndefined();
    expect(storedLook('nope')).toBeUndefined();
    localStorage.setItem(LOOK_KEY, '{"language":"fr"}');
    localStorage.setItem(WIZARD_SEEN_KEY, '1');
    stop = await startLook({ agentBuild: false });
    expect(read()).toEqual({ language: 'uk', theme: 'system' });
  });

  it('is written once at the first read, from what the browser is', async () => {
    stop = await startLook({ agentBuild: true });
    expect(read()).toEqual({ language: 'uk', theme: 'dark' });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    stop();
    localStorage.clear();
    stop = await startLook({ agentBuild: false });
    expect(read()).toEqual({ language: 'system', theme: 'system' });
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});

describe('the language of a look', () => {
  it('resolves «Як у системі» over the device list, and a pick wins over it', () => {
    expect(spokenLanguage({ language: 'system', theme: 'system' }, ['de-DE', 'uk-UA'])).toBe('uk');
    expect(spokenLanguage({ language: 'system', theme: 'system' }, ['de-DE'])).toBe('en');
    expect(spokenLanguage({ language: 'en', theme: 'system' }, ['uk-UA'])).toBe('en');
  });
});

describe('a pick on a browser device', () => {
  it('is kept, applied at once (language and theme), and followed by another tab through the storage event', async () => {
    localStorage.setItem(WIZARD_SEEN_KEY, '1');
    stop = await startLook({ agentBuild: false });
    expect(language.value).toBe('uk');

    expect(await pickLook({ language: 'en', theme: 'light' })).toBe(true);
    expect(read()).toEqual({ language: 'en', theme: 'light' });
    expect(language.value).toBe('en');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(lookState().look).toEqual({ language: 'en', theme: 'light' });

    localStorage.setItem(LOOK_KEY, JSON.stringify({ language: 'uk', theme: 'dark' }));
    window.dispatchEvent(new StorageEvent('storage', { key: LOOK_KEY }));
    await until(() => {
      expect(language.value).toBe('uk');
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('changes nothing when the storage refuses', async () => {
    stop = await startLook({ agentBuild: true });
    const refuse = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('quota');
    });
    try {
      expect(await pickLook({ language: 'en', theme: 'light' })).toBe(false);
    } finally {
      refuse.mockRestore();
    }
    expect(lookState().look).toEqual({ language: 'uk', theme: 'dark' });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});

/** A bridge of a shell that keeps the look; `push` is the shell telling the page of a change, `kept` what `setLook` answers. */
const fakeShell = (held: ShellLookState) => {
  let listener: ((state: ShellLookState) => void) | undefined;
  const asked: Look[] = [];
  const bridge = {
    look: held,
    setLook: (look: Look): Promise<ShellLookState | undefined> => {
      asked.push(look);
      return Promise.resolve(bridge.kept === undefined ? undefined : { ...held, look });
    },
    onLook: (next: (state: ShellLookState) => void) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    },
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(null),
    kept: true as true | undefined,
  };
  Reflect.set(window, 'onartShell', bridge);
  return {
    bridge: bridge as unknown as LookShellBridge & { kept: true | undefined },
    asked,
    push: (state: ShellLookState) => listener?.(state),
  };
};

describe('the look in the shell window', () => {
  it('starts from what the shell held at load with the shell’s own system list, picks through the shell, and follows its push', async () => {
    const shell = fakeShell({
      look: { language: 'system', theme: 'system' },
      languages: ['en-GB'],
      dark: false,
    });
    stop = await startLook({ agentBuild: false });
    expect(language.value).toBe('en');
    expect(localStorage.getItem(LOOK_KEY)).toBeNull();

    expect(await pickLook({ language: 'uk', theme: 'dark' })).toBe(true);
    expect(shell.asked).toEqual([{ language: 'uk', theme: 'dark' }]);
    expect(language.value).toBe('uk');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    shell.push({ look: { language: 'en', theme: 'light' }, languages: ['en-GB'], dark: false });
    await until(() => {
      expect(language.value).toBe('en');
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    (shell.bridge as { kept: true | undefined }).kept = undefined;
    expect(await pickLook({ language: 'uk', theme: 'system' })).toBe(false);
    expect(lookState().look).toEqual({ language: 'en', theme: 'light' });
  });
});

describe('the script of the page head', () => {
  const SCRIPT = readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'public', 'look-boot.js'),
    'utf8',
  );

  /** Runs the script over a root and two metas, for a look kept in storage and a system theme, and answers what it set. */
  const boot = (look: Look | null, dark: boolean) => {
    const attributes = new Map<string, string>();
    const metas = {
      'meta[name="color-scheme"]': new Map<string, string>(),
      'meta[name="theme-color"]': new Map<string, string>(),
    };
    const meta = (map: Map<string, string>) => ({
      setAttribute: (k: string, v: string) => map.set(k, v),
    });
    const fakeDocument = {
      documentElement: { setAttribute: (k: string, v: string) => attributes.set(k, v) },
      querySelector: (selector: keyof typeof metas) => meta(metas[selector]),
    };
    const fakeWindow = {
      matchMedia: () => ({ matches: dark }),
      localStorage: { getItem: () => (look === null ? null : JSON.stringify(look)) },
    };
    runInNewContext(SCRIPT, { window: fakeWindow, document: fakeDocument });
    return {
      theme: attributes.get('data-theme'),
      colorScheme: metas['meta[name="color-scheme"]'].get('content'),
      themeColor: metas['meta[name="theme-color"]'].get('content'),
    };
  };

  it('sets what the module sets for the same look and the same system, before the first paint', () => {
    for (const theme of ['system', 'dark', 'light'] as const) {
      for (const dark of [true, false]) {
        const look: Look = { language: 'uk', theme };
        expect(boot(look, dark)).toEqual(lookAttributes(look, dark));
      }
    }
    expect(boot(null, false)).toEqual(
      lookAttributes({ language: 'system', theme: 'system' }, false),
    );
  });
});
