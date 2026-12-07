import { afterEach, describe, expect, it } from 'vitest';

import { LOOK_CHANNEL, buildBridge } from './bridge.ts';
import { secureWebPreferences, studioOrigin } from './guards.ts';
import { registerBridgeHandlers } from './ipc.ts';
import { firstLook, lookBackground, lookFile, startShellLook } from './look.ts';
import { setShellDark, shellScheme } from './shell-look.ts';
import { setShellLanguage, shellLanguage } from './speech.ts';
import { fakeShell } from './testing/fakes.ts';
import { fakeFiles } from './testing/fakes-folder.ts';
import { fakeLog } from './testing/fakes-log.ts';
import { fakeTheme } from './testing/fakes-tray.ts';
import { fakeWindow } from './testing/fakes-window.ts';
import { WINDOW_BACKGROUND, WINDOW_BACKGROUND_LIGHT } from './window-controls.ts';

const DATA = 'E:\\data';
const FILE = lookFile(DATA);
const DATABASE = `${DATA}\\studio.db`;
const ORIGIN = studioOrigin(9240);

afterEach(async () => {
  await setShellLanguage('uk');
  setShellDark(true);
});

/** A look started over fakes; the files and the theme are returned so a test can read and move them. */
const start = (files = fakeFiles(), theme = fakeTheme(), instance = false) => ({
  files,
  theme,
  started: startShellLook({ files, log: fakeLog(), theme, dataDir: DATA, instance }),
});

const aWindow = () =>
  fakeWindow({
    title: 't',
    width: 1,
    height: 1,
    webPreferences: secureWebPreferences('preload.cjs'),
  });

describe('the look before the window chose', () => {
  it('is the defaults by device: an instance Ukrainian and dark, a used data folder Ukrainian and the system theme, any other the system in both', () => {
    expect(firstLook({ instance: true, usedBefore: true })).toEqual({
      language: 'uk',
      theme: 'dark',
    });
    expect(firstLook({ instance: false, usedBefore: true })).toEqual({
      language: 'uk',
      theme: 'system',
    });
    expect(firstLook({ instance: false, usedBefore: false })).toEqual({
      language: 'system',
      theme: 'system',
    });
  });

  it('is written once, at the first start, from what the data folder is', async () => {
    const used = fakeFiles();
    used.texts.set(DATABASE, 'x');
    const first = start(used);
    expect((await first.started).state().look).toEqual({ language: 'uk', theme: 'system' });
    expect(JSON.parse(used.texts.get(FILE) ?? '')).toEqual({ language: 'uk', theme: 'system' });

    const instance = start(fakeFiles(), fakeTheme(), true);
    expect((await instance.started).state().look).toEqual({ language: 'uk', theme: 'dark' });
    expect(instance.files.texts.has(FILE)).toBe(true);
  });

  it('is decided again from a broken file, and the file is written whole', async () => {
    const files = fakeFiles();
    files.texts.set(FILE, '{"language":"fr"}');
    const { started } = start(files);
    expect((await started).state().look).toEqual({ language: 'system', theme: 'system' });
    expect(JSON.parse(files.texts.get(FILE) ?? '')).toEqual({
      language: 'system',
      theme: 'system',
    });
  });
});

describe('the look in force', () => {
  it('keeps a stored look and speaks it: «Як у системі» resolves over the system list, a pick wins over it', async () => {
    const files = fakeFiles();
    files.texts.set(FILE, '{"language":"system","theme":"system"}');
    const theme = fakeTheme();
    theme.languages = ['en-GB', 'uk-UA'];
    await start(files, theme).started;
    expect(shellLanguage()).toBe('en');

    files.texts.set(FILE, '{"language":"uk","theme":"light"}');
    await start(files, theme).started;
    expect(shellLanguage()).toBe('uk');
  });

  it('writes a pick, speaks it and shows it on the window (ground and push); one that cannot be kept changes nothing', async () => {
    const files = fakeFiles();
    const look = await start(files, fakeTheme(true)).started;
    const window = aWindow();
    look.attach(window);

    const state = await look.set({ language: 'en', theme: 'light' });
    expect(state?.look).toEqual({ language: 'en', theme: 'light' });
    expect(shellLanguage()).toBe('en');
    expect(JSON.parse(files.texts.get(FILE) ?? '')).toEqual({ language: 'en', theme: 'light' });
    expect(window.backgrounds.at(-1)).toBe(WINDOW_BACKGROUND_LIGHT);
    expect(shellScheme()).toBe('light');
    expect(window.sent.at(-1)?.channel).toBe(LOOK_CHANNEL);

    files.writeFails = true;
    expect(await look.set({ language: 'uk', theme: 'dark' })).toBeUndefined();
    expect(look.state().look).toEqual({ language: 'en', theme: 'light' });
    expect(shellLanguage()).toBe('en');
  });

  it('follows the system theme live while the look says «Як у системі»', async () => {
    const theme = fakeTheme(true);
    const look = await start(fakeFiles(), theme).started;
    const window = aWindow();
    look.attach(window);
    theme.switchTo(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(window.backgrounds.at(-1)).toBe(lookBackground(false));
    expect(lookBackground(true)).toBe(WINDOW_BACKGROUND);
  });
});

describe('the look over the bridge', () => {
  it('answers the page that loads from the studio, refuses a frame outside it, and judges a pick before it acts', async () => {
    const shell = fakeShell();
    const look = await start().started;
    registerBridgeHandlers(shell.ports, () => ORIGIN, undefined, { look });

    expect(shell.ipc.invoke('onart-shell:look-sync', ORIGIN)).toMatchObject({
      look: { language: 'system' },
    });
    expect(shell.ipc.invoke('onart-shell:look-sync', 'https://elsewhere.example/')).toBeNull();

    const bad = await shell.ipc.invoke('onart-shell:set-look', ORIGIN, {
      language: 'fr',
      theme: 'dark',
    });
    const foreign = await shell.ipc.invoke('onart-shell:set-look', 'https://elsewhere.example/', {
      language: 'en',
      theme: 'dark',
    });
    expect([bad, foreign]).toEqual([null, null]);
    expect(look.state().look).toEqual({ language: 'system', theme: 'system' });

    const good = await shell.ipc.invoke('onart-shell:set-look', ORIGIN, {
      language: 'en',
      theme: 'dark',
    });
    expect(good).toMatchObject({ look: { language: 'en', theme: 'dark' } });
  });
});

describe('the page side of the look', () => {
  it('reads the look the shell holds at load, and takes anything odd for none', () => {
    const answer = {
      look: { language: 'uk', theme: 'light' },
      languages: ['uk-UA', 3],
      dark: true,
    };
    const read = (value: unknown) =>
      buildBridge({ invoke: () => Promise.resolve(null), sendSync: () => value }).look;
    expect(read(answer)).toEqual({
      look: { language: 'uk', theme: 'light' },
      languages: ['uk-UA'],
      dark: true,
    });
    expect(read({ ...answer, look: { language: 'de', theme: 'light' } })).toBeUndefined();
    expect(read(null)).toBeUndefined();
    expect(
      buildBridge({
        invoke: () => Promise.resolve(null),
        sendSync: () => {
          throw new Error('no shell');
        },
      }).look,
    ).toBeUndefined();
  });
});
