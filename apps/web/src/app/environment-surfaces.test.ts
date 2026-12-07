import { beforeEach, describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useNotificationStore } from '../shared/lib/index.ts';
import { answerDataFolderChecks, installShell } from '../testing/app-studio.ts';
import { fakeEnvironmentStudio } from '../testing/environment-studio.ts';
import {
  action,
  firstRunSteps,
  firstRunTitle,
  INSTALLED,
  text,
  NEEDS_SYNC,
  NO_CARD,
  toastButton,
  toastStarts,
  useEnvironmentHarness,
  WIZARD_KEY,
  wizardReady,
} from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import {
  atStudio,
  cleanupApps,
  find,
  onPage,
  openApp,
  pressOnFocus,
  setHost,
  settingsReady,
  studioReady,
} from './settings-harness.ts';

import { pickFromPathMenu } from '../testing/path-menu.ts';
import { until } from '../testing/until.ts';

useEnvironmentHarness();

/** The root an installed app runs in, its data folder, and the folder «Змінити» picks. */
const ROOT = 'C:\\Users\\Me\\Onart';
const ROOT_DATA = `${ROOT}\\data`;
const PICKED = 'F:\\Studio';

const steps = firstRunSteps;

describe('the first-run wizard', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens the window on the engine screen, with the focus on the download, so Enter installs', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    const m = await openApp('/', studio);
    await wizardReady();
    expect(firstRunTitle()).toBe(steps().engine.title);
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
    await until(() => {
      expect(document.activeElement).toBe(action());
    });
    expect(action().closest('[data-testid="engine-row-comfy"]')).not.toBeNull();
    expect(find('.p-studio'), 'the studio stays under the window').not.toBeNull();
    // Enter on a focused button is the browser's click
    action().click();
    await until(() => {
      expect(find('[data-testid="engine-step"]')?.getAttribute('data-state')).toBe('installing');
    });
    expect(studio.calls).toEqual(['install']);
  });

  it('names the root of an installed app and changes it through the shell: judged as a root, one confirm, the data folder sent', async () => {
    const shell = installShell({
      dataFolder: { path: ROOT_DATA, changeable: true, root: ROOT },
      picks: [PICKED],
    });
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.gallery.frames = [];
    const answers = answerDataFolderChecks(studio);
    // an empty gallery does not open the window by itself: its «Завантажити рушій» does
    const m = await openApp('/', studio);
    await studioReady(m);
    await until(() => {
      expect(find('[data-testid="gallery-step-engine"]')).not.toBeNull();
    });
    click(onPage('[data-testid="gallery-step-engine"]'));
    await wizardReady();
    await until(() => {
      expect(
        (find('[data-testid="root-folder-field"] input') as HTMLInputElement | null)?.value,
      ).toBe(ROOT);
    });
    await pickFromPathMenu('root-folder', 'change');
    await until(() => {
      expect(find('[data-testid="app-data-confirm"]')).not.toBeNull();
    });
    expect(shell.asked).toEqual(['root']);
    expect(answers.checks).toEqual([`root:${PICKED}`]);
    expect(shell.moves).toEqual([]);
    click(onPage('[data-testid="app-data-confirm"]'));
    await until(() => {
      expect(shell.moves).toEqual([`${PICKED}\\data`]);
    });
  });

  it('refuses the root’s change once the studio holds a frame, and asks nothing', async () => {
    const shell = installShell({
      dataFolder: { path: ROOT_DATA, changeable: true, root: ROOT },
      picks: [PICKED],
    });
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    const answers = answerDataFolderChecks(studio);
    await openApp('/', studio);
    await wizardReady();
    const pick = await pickFromPathMenu('root-folder', 'change', false);
    expect(pick.getAttribute('aria-disabled')).toBe('true');
    click(pick);
    await Promise.resolve();
    expect(shell.asked).toEqual([]);
    expect(answers.checks).toEqual([]);
  });

  it('«Не показувати» ends it for good; closing it any other way lets it return', async () => {
    await openApp('/', fakeEnvironmentStudio({ state: 'not-installed' }));
    await wizardReady();
    pressOnFocus('Escape');
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    expect(localStorage.getItem(WIZARD_KEY)).toBeNull();
    cleanupApps();
    document.body.replaceChildren();
    await openApp('/', fakeEnvironmentStudio({ state: 'not-installed' }));
    await wizardReady();
    click(onPage('[data-testid="first-run-dismiss"]'));
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    expect(localStorage.getItem(WIZARD_KEY)).not.toBeNull();
    cleanupApps();
    document.body.replaceChildren();
    const again = await openApp('/', fakeEnvironmentStudio({ state: 'not-installed' }));
    await studioReady(again);
    await until(() => {
      expect(find('[data-testid="memory"]')).not.toBeNull();
    });
    expect(find('[data-testid="first-run-box"]')).toBeNull();
  });

  it('«Далі» walks the engine, the models and the agents with the strip following, «Назад» returns to the step before, and the last step ends it', async () => {
    await openApp('/', fakeEnvironmentStudio({ state: 'not-installed' }));
    await wizardReady();
    const strip = () => find('[data-testid="first-run-strip"]')?.getAttribute('aria-label');
    const ids = ['engine', 'models', 'agents'] as const;
    const titleOf = (at: 1 | 2 | 3): string => steps()[ids[at - 1] ?? 'engine'].title;
    const stripOf = (at: 1 | 2 | 3): string =>
      w().web.pages.pSettings.firstRun.stepOf(at, 3, steps()[ids[at - 1] ?? 'engine'].name);
    const picture = () => find('[data-testid="first-run-picture"]')?.getAttribute('data-step');
    expect([strip(), picture()]).toEqual([stripOf(1), 'engine']);
    expect(find('[data-testid="first-run-back"]'), 'the first step has no way back').toBeNull();
    click(onPage('[data-testid="first-run-next"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(titleOf(2));
    });
    expect([strip(), picture()]).toEqual([stripOf(2), 'models']);
    expect(find('[data-testid="first-run-door-cloud"]')).not.toBeNull();
    click(onPage('[data-testid="first-run-next"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(titleOf(3));
    });
    expect([strip(), picture()]).toEqual([stripOf(3), 'agents']);
    click(onPage('[data-testid="first-run-back"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(titleOf(2));
    });
    click(onPage('[data-testid="first-run-back"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(titleOf(1));
    });
    expect(find('[data-testid="first-run-back"]')).toBeNull();
    for (const at of [2, 3] as const) {
      click(onPage('[data-testid="first-run-next"]'));
      await until(() => {
        expect(firstRunTitle()).toBe(titleOf(at));
      });
    }
    click(onPage('[data-testid="first-run-next"]'));
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    expect(localStorage.getItem(WIZARD_KEY)).not.toBeNull();
  });

  it('a door of the models screen opens the settings there and the window returns on the same screen', async () => {
    const m = await openApp('/', fakeEnvironmentStudio({ state: 'not-installed' }));
    await wizardReady();
    click(onPage('[data-testid="first-run-next"]'));
    await until(() => {
      expect(find('[data-testid="first-run-open-llm"]')).not.toBeNull();
    });
    click(onPage('[data-testid="first-run-open-llm"]'));
    await settingsReady();
    expect(m.router.currentRoute.value.query.settings).toBe('local-models');
    expect(find('[data-testid="first-run-box"]')).toBeNull();
    pressOnFocus('Escape');
    await atStudio(m);
    await until(() => {
      expect(firstRunTitle()).toBe(steps().models.title);
    });
  });

  it('says the hardware before anything downloads: with no card the server is offered, the download is not, and the focus waits on «Далі»', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.setHardware(NO_CARD);
    const m = await openApp('/', studio);
    await wizardReady();
    await until(() => {
      expect(text('[data-testid="env-hardware"]')).toContain(
        w().web.entities.environment.hardware.titleNone,
      );
    });
    expect(studio.hardwareReads).toBeGreaterThan(0);
    expect(studio.calls).toEqual([]);
    expect(find('[data-testid="env-action"]')).toBeNull();
    await until(() => {
      expect(document.activeElement).toBe(find('[data-first-run-next]'));
    });
    click(onPage('[data-testid="env-connect-server"]'));
    await until(() => {
      expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    });
    expect(studio.calls).toEqual([]);
  });

  it('shows why the installer refused, with the way out: another folder is the screen’s own engine row, no settings window', async () => {
    // a browser: no shell bridge (an earlier test of this file may have left one)
    Reflect.deleteProperty(window, 'onartShell');
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    const m = await openApp('/', studio);
    await wizardReady();
    studio.refuseNext({ code: 'INVALID_INPUT', data: { problems: [{ kind: 'place' }] } });
    await until(() => {
      expect(action()).toBeTruthy();
    });
    action().click();
    await until(() => {
      expect(text('[data-testid="env-refusal"]')).toBe(w().web.entities.environment.problems.place);
    });
    click(onPage('[data-testid="env-way-folder"]'));
    // no shell here: the engine's row is edited in place
    await until(() => {
      expect(document.activeElement).toBe(find('[data-folder-field="engine"] input'));
    });
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
  });

  it.each([
    ['an installed engine', INSTALLED],
    ['a stale lock', NEEDS_SYNC],
  ])('does not open for %s', async (_name, status) => {
    const m = await openApp('/', fakeEnvironmentStudio(status));
    await studioReady(m);
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
  });

  it('never opens for a studio reached over the network', async () => {
    setHost('http://192.168.1.20:9240/app/');
    const m = await openApp('/', fakeEnvironmentStudio({ state: 'not-installed' }));
    await studioReady(m);
    await until(() => {
      expect(find('[data-testid="memory-trigger"]')).not.toBeNull();
    });
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
  });

  it('leaves the user on a settings page he opened himself', async () => {
    const m = await openApp('/settings/llm', fakeEnvironmentStudio({ state: 'not-installed' }));
    await settingsReady();
    await until(() => {
      expect(m.router.currentRoute.value.fullPath).toBe(
        `/p/${m.studio.project}?settings=local-models`,
      );
    });
    expect(find('[data-testid="first-run-box"]')).toBeNull();
  });

  it('tells of an install that ended off screen and its button opens «Локальний рушій»', async () => {
    localStorage.setItem(WIZARD_KEY, '1');
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    const m = await openApp('/', studio);
    await studioReady(m);
    studio.step(1);
    studio.finish();
    await until(() => {
      expect(toastStarts(w().web.entities.environment.engineInstalled(''))).toBe(true);
    });
    click(toastButton('Рушій встановлено'));
    await settingsReady();
    expect(m.router.currentRoute.value.query.settings).toBe('engine');
  });

  it('tells of an install that failed off screen and its button opens «Локальний рушій», where the reason is', async () => {
    localStorage.setItem(WIZARD_KEY, '1');
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    const m = await openApp('/', studio);
    await studioReady(m);
    studio.step(1);
    studio.fail(1);
    await until(() => {
      expect(toastStarts(w().web.entities.environment.installFailed)).toBe(true);
    });
    // the failure stays in «Сповіщення» until he deletes it
    expect(useNotificationStore().rows.map((row) => row.tone)).toEqual(['failed']);
    click(toastButton('Встановлення не вдалося'));
    await settingsReady();
    expect(m.router.currentRoute.value.query.settings).toBe('engine');
  });
});
