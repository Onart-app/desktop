import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { handleDataFolderProblem, problemBoxPage } from './data-folder-box.ts';
import { defaultRoot, pointerFile, pointerText, rootDataDir } from './data-folder.ts';
import { actionUrl } from './shell-page.ts';
import { fakeShell } from './testing/fakes.ts';
import { FAKE_HOME } from './testing/fakes-folder.ts';
import { settle } from './testing/fakes-tray.ts';

import type { DataFolderProblem } from './data-folder.ts';
import type { PageAction } from './shell-page.ts';

const INSTALL = join('E:\\', 'Onart');
const PLACE = { install: INSTALL, home: FAKE_HOME, bootDir: join(INSTALL, 'resources', 'boot') };
const MISSING: DataFolderProblem = { kind: 'missing', folder: 'F:\\Art\\Onart-data' };

const setup = () => {
  const fake = fakeShell();
  const ports = { app: fake.app, windows: fake.windows, files: fake.files };
  const show = (problem: DataFolderProblem = MISSING): Promise<void> =>
    handleDataFolderProblem(ports, PLACE, problem);
  /** Shows the page, the user presses `actions` one after another, and the process ends. */
  const run = async (...actions: PageAction[]): Promise<void> => {
    const done = show();
    for (const action of actions) {
      await settle();
      fake.windows.created.at(-1)?.navigateTo(actionUrl(action));
    }
    await done;
  };
  return { ...fake, show, run };
};

describe('the page for a data folder that cannot be used', () => {
  it('opens one window of the app’s own, with no bridge and no native box, and says the folder was not found', async () => {
    const { run, windows, dialogs } = setup();
    await run('quit');
    expect(windows.created).toHaveLength(1);
    const [window] = windows.created;
    expect(window?.options.frameless).toBe(true);
    expect(window?.options.webPreferences).not.toHaveProperty('preload');
    expect(decodeURIComponent(window?.loaded[0] ?? '')).toContain('F:\\Art\\Onart-data');
    expect(dialogs.picked).toEqual([]);
  });

  it('points Electron at the boot folder before ready, never at the data folder', async () => {
    const { run, app } = setup();
    await run('quit');
    expect(app.log.slice(0, 5)).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
      'ready',
    ]);
    for (const path of app.paths.values()) expect(path.startsWith(PLACE.bootDir)).toBe(true);
  });

  it('points Electron at the boot folder before it first yields', async () => {
    const { show, app, windows } = setup();
    const shown = show();
    expect(app.log.slice(0, 4)).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
    ]);
    await settle();
    windows.created[0]?.navigateTo(actionUrl('quit'));
    await shown;
  });

  it('«Спробувати знову» starts a fresh process and writes nothing', async () => {
    const { run, app, files } = setup();
    await run('retry');
    expect(app.relaunches).toBe(1);
    expect(app.exits).toEqual([0]);
    expect(files.log).toEqual([]);
  });

  it('«Типова тека» makes <home>\\Onart\\data, writes the pointer as { root }, and restarts', async () => {
    const { run, app, files } = setup();
    await run('default-folder');
    const data = rootDataDir(defaultRoot(FAKE_HOME));
    expect(files.folders.has(data)).toBe(true);
    expect(files.texts.get(pointerFile(INSTALL))).toBe(pointerText(data));
    expect(JSON.parse(files.texts.get(pointerFile(INSTALL)) ?? '')).toEqual({
      root: defaultRoot(FAKE_HOME),
    });
    expect(app.relaunches).toBe(1);
    expect(app.exits).toEqual([0]);
  });

  it('«Вийти» leaves without a restart and writes nothing; so does closing the window', async () => {
    const quit = setup();
    await quit.run('quit');
    expect(quit.app.relaunches).toBe(0);
    expect(quit.app.exits).toEqual([0]);
    expect(quit.files.log).toEqual([]);

    const closed = setup();
    const done = closed.show();
    await settle();
    closed.windows.created[0]?.userClose();
    await done;
    expect(closed.app.relaunches).toBe(0);
    expect(closed.app.exits).toEqual([0]);
  });

  it('shows the page again with the reason when the default cannot be written', async () => {
    const { run, app, files, windows } = setup();
    files.writeFails = true;
    await run('default-folder', 'quit');
    expect(windows.created).toHaveLength(1);
    expect(windows.created[0]?.loaded).toHaveLength(2);
    expect(app.relaunches).toBe(0);
  });
});

describe('problemBoxPage', () => {
  it('words a broken pointer in plain words and offers the default folder', () => {
    const { html } = problemBoxPage(
      { kind: 'broken', message: 'Не вдалося записати вказівник на теку: EPERM' },
      FAKE_HOME,
    );
    expect(html).toContain('EPERM');
    expect(html).toContain(actionUrl('default-folder'));
    expect(html).toContain(defaultRoot(FAKE_HOME));
    expect(html).not.toContain('onart-data.json');
  });
});
