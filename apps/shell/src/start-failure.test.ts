import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { actionUrl } from './shell-page.ts';
import { showStartFailure } from './start-failure.ts';
import { fakeShell } from './testing/fakes.ts';
import { settle } from './testing/fakes-tray.ts';

const BOOT_DIR = join('E:\\', 'Onart', 'resources', 'boot');
const REASON = 'Немає доступу до теки даних';

const setup = () => {
  const fake = fakeShell();
  const boxes: { title: string; content: string }[] = [];
  const show = (code = 3): Promise<void> =>
    showStartFailure(
      {
        app: fake.app,
        windows: fake.windows,
        bootDir: BOOT_DIR,
        showErrorBox: (title, content) => boxes.push({ title, content }),
      },
      REASON,
      code,
    );
  return { ...fake, boxes, show };
};

describe('an app that cannot start', () => {
  it('says why on a page in a window of its own, waits for «Вийти», then ends with the code', async () => {
    const { show, windows, app, boxes } = setup();
    const shown = show();
    await settle();
    expect(windows.created).toHaveLength(1);
    const [window] = windows.created;
    expect(window?.options.frameless).toBe(true);
    expect(window?.options.webPreferences).not.toHaveProperty('preload');
    const page = decodeURIComponent(window?.loaded[0] ?? '');
    expect(page).toContain(REASON);
    expect(page).toContain(actionUrl('quit'));
    // the user is still reading it
    expect(app.exits).toEqual([]);
    // the page goes nowhere else and opens no window
    expect(window?.navigateTo('https://example.com/')).toBe(true);
    expect(window?.windowOpen('https://example.com/')).toEqual({ action: 'deny' });
    expect(app.exits).toEqual([]);

    window?.navigateTo(actionUrl('quit'));
    await shown;
    expect(app.exits).toEqual([3]);
    expect(boxes).toEqual([]);
  });

  it('ends with the code when the user closes the window, and writes under the boot folder only', async () => {
    const { show, windows, app, boxes } = setup();
    const shown = show(5);
    // before the first yield: Electron's folders are set while it can still take them
    expect(app.log.slice(0, 4)).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
    ]);
    await settle();
    windows.created[0]?.userClose();
    await shown;
    expect(app.exits).toEqual([5]);
    expect(boxes).toEqual([]);
    for (const path of app.paths.values()) expect(path.startsWith(BOOT_DIR)).toBe(true);
  });

  it('uses a native box only when no window can be made at all', async () => {
    const { show, windows, app, boxes } = setup();
    windows.create = () => {
      throw new Error('no display');
    };
    await show(4);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]?.content).toContain(REASON);
    expect(app.exits).toEqual([4]);
  });
});
