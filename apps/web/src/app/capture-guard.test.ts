import { afterEach, describe, expect, it } from 'vitest';

import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, need } from './gallery-harness.ts';
import { menuRow, openProjects, useProjectsHarness } from './projects-harness.ts';

useProjectsHarness();

// The window hides from screen capture only while the anonymous session's workspace is on screen: the page says its state to the Electron shell,
// at mount and at every change.

const AT = '2026-10-29T10:00:00.000Z';

/** A shell bridge that records what the page says about the capture guard, and answers that the window is protected as asked. */
function installGuard(): boolean[] {
  const said: boolean[] = [];
  Reflect.set(window, 'onartShell', {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: () => Promise.resolve(null),
    setCaptureGuard: (on: boolean) => {
      said.push(on);
      return on;
    },
  });
  return said;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'onartShell');
});

describe('the capture guard', () => {
  it('is said on when the session’s workspace comes on screen and off when another one does, not while the session merely lives', async () => {
    const said = installGuard();
    const world = fakeProjectsStudio();
    const { root, studio } = await openProjects(world);
    expect(said.at(-1)).toBe(false);

    // the session starts (here or in another window): the screen still shows the ordinary workspace
    const session = await studio.client.anonymous.start();
    studio.emit({ id: 9000, type: 'workspace.changed', at: AT, data: { id: session.workspaceId } });
    click(need(root, '[data-testid="workspace-head"]'));
    const enter = await until(() => menuRow('Анонімний сеанс'));
    expect(said.at(-1)).toBe(false);

    click(enter);
    await until(() => {
      expect(said.at(-1)).toBe(true);
    });
    click(await until(() => need(root, '[data-testid="session-head-menu"]')));
    click(await until(() => menuRow('Основний')));
    await until(() => {
      expect(said.at(-1)).toBe(false);
    });
  });
});
