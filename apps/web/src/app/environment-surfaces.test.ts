import { beforeEach, describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { formatGb, useNotificationStore } from '../shared/lib/index.ts';
import { fakeEnvironmentStudio } from '../testing/environment-studio.ts';
import {
  action,
  firstRunSteps,
  firstRunTitle,
  INSTALLED,
  text,
  NEEDS_SYNC,
  NO_CARD,
  openEnvironmentSection,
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
import { until } from '../testing/until.ts';

import type { EnvironmentStatus, HardwareFacts } from '@onart/contracts';

useEnvironmentHarness();

const steps = firstRunSteps;
const words = () => w().web.pages.pSettings.firstRun;

/** What the pins say the two engines weigh. */
const SIZES = { comfy: 4_400_000_000, llama: 750_000_000 };
/** Neither engine is here, and the pins know what each weighs. */
const BOTH_MISSING: EnvironmentStatus = {
  state: 'not-installed',
  llama: { state: 'not-supplied' },
  download: SIZES,
};
/** A PC whose engine drive has 100 MiB free. */
const SMALL_DRIVE: HardwareFacts = {
  gpus: [],
  ramMb: 65_536,
  os: { platform: 'win32', release: '10.0.26300', build: 26_300 },
  engineDisk: { drive: 'E:', freeMb: 100 },
};

const primary = (): HTMLElement => onPage('[data-testid="first-run-primary"]');
const partState = (id: string): string | null | undefined =>
  find(`[data-testid="local-part-${id}"]`)?.getAttribute('data-state');

describe('the first-run wizard', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens on its first screen with the focus on «Встановити», whose sum is what is missing; one press starts ComfyUI and queues llama.cpp, which starts when ComfyUI is done', async () => {
    const studio = fakeEnvironmentStudio(BOTH_MISSING);
    const m = await openApp('/', studio);
    await wizardReady();
    expect(firstRunTitle()).toBe(steps().local.title);
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
    expect(find('.p-studio'), 'the studio stays under the window').not.toBeNull();
    await until(() => {
      expect(text('[data-testid="first-run-primary"]')).toBe(
        words().install(formatGb(SIZES.comfy + SIZES.llama)),
      );
      expect(document.activeElement).toBe(primary());
    });
    click(primary());
    await until(() => {
      expect(studio.calls).toEqual(['install']);
    });
    await until(() => {
      expect(partState('llama')).toBe('queued');
    });
    studio.finish();
    await until(() => {
      expect(studio.calls).toEqual(['install', 'install']);
    });
    // a started screen goes on with «Далі», and no skip
    expect(text('[data-testid="first-run-primary"]')).toBe(words().next);
    expect(find('[data-testid="first-run-skip"]')).toBeNull();
  });

  it('«Повторити» of a failed part starts that part only', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed', download: SIZES });
    await openApp('/', studio);
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-primary"]')).not.toBeNull();
    });
    click(primary());
    await until(() => {
      expect(studio.calls).toEqual(['install']);
    });
    studio.fail(1);
    await until(() => {
      expect(partState('comfy')).toBe('failed');
    });
    click(onPage('[data-testid="local-part-comfy-retry"]'));
    await until(() => {
      expect(studio.calls).toEqual(['install', 'install']);
    });
  });

  it('a card the fit rule says does not fit shows its alert word and stands the install quiet beside «Далі», with no skip', async () => {
    const studio = fakeEnvironmentStudio(BOTH_MISSING);
    studio.setHardware(NO_CARD);
    await openApp('/', studio);
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-warning"]')).not.toBeNull();
    });
    expect(find('[data-testid="first-run-install"]')).not.toBeNull();
    expect(onPage('[data-testid="first-run-primary"]').getAttribute('data-kind')).toBe('next');
    expect(find('[data-testid="first-run-skip"]')).toBeNull();
    expect(studio.calls).toEqual([]);
  });

  it('a drive short of room says so and disables the install', async () => {
    const studio = fakeEnvironmentStudio(BOTH_MISSING);
    studio.facts = SMALL_DRIVE;
    await openApp('/', studio);
    await wizardReady();
    await until(() => {
      expect(text('[data-testid="first-run-folder-refusal"]')).toBe(
        words().folder.noRoom(formatGb(SIZES.comfy + SIZES.llama)),
      );
    });
    expect((primary() as HTMLButtonElement).disabled).toBe(true);
    expect(find('[data-testid="first-run-skip"]'), 'the skip stays').not.toBeNull();
    expect(studio.calls).toEqual([]);
  });

  it('says why the installer refused to start, in the note under the rows', async () => {
    const studio = fakeEnvironmentStudio(BOTH_MISSING);
    await openApp('/', studio);
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-primary"]')).not.toBeNull();
    });
    studio.refuseNext({ code: 'INVALID_INPUT', data: { problems: [{ kind: 'place' }] } });
    click(primary());
    await until(() => {
      expect(text('[data-testid="local-note"]')).toBe(w().web.entities.environment.problems.place);
    });
  });

  it('the first screen shows the folder in force in its folder row, and no screen holds a local-generation switch; «Пропустити крок» installs nothing and the engines stay offered in «Локальний рушій»', async () => {
    const studio = fakeEnvironmentStudio(BOTH_MISSING);
    await openApp('/', studio);
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-skip"]')).not.toBeNull();
    });
    // the row names the folder the engines and the models lie in: the one in force, as the settings say it
    await until(() => {
      expect(find('[data-testid="first-run-folder"]')).not.toBeNull();
    });
    const folder = onPage('[data-testid="first-run-folder"]');
    expect(folder.textContent).toContain('E:\\MyStudio');
    expect(folder.textContent).toContain(words().folder.name);
    expect(find('[data-testid="engine-local"]')).toBeNull();
    for (const step of ['servers', 'agents'] as const) {
      click(onPage('[data-testid="first-run-skip"], [data-testid="first-run-primary"]'));
      await until(() => {
        expect(firstRunTitle()).toBe(steps()[step].title);
      });
      // the folder belongs to the first screen only
      expect(find('[data-testid="first-run-folder"]')).toBeNull();
      expect(find('[data-testid="engine-local"]')).toBeNull();
    }
    expect(studio.calls).toEqual([]);
    expect(studio.localSets).toEqual([]);

    // later the engine is offered in its own section, and the switch stands there
    cleanupApps();
    document.body.replaceChildren();
    localStorage.setItem(WIZARD_KEY, '1');
    const later = fakeEnvironmentStudio({ state: 'not-installed' });
    await openEnvironmentSection(later);
    await until(() => {
      expect(find('[data-testid="env-action"]')).not.toBeNull();
    });
    expect(action()).toBeTruthy();
    expect(find('[data-testid="engine-local"]')).not.toBeNull();
    expect(later.calls).toEqual([]);
  });

  it('«Не показувати» ends it for good; Esc closes it for now and the next start opens it on the screen it was on', async () => {
    await openApp('/', fakeEnvironmentStudio(BOTH_MISSING));
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-skip"]')).not.toBeNull();
    });
    click(onPage('[data-testid="first-run-skip"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(steps().servers.title);
    });
    pressOnFocus('Escape');
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    expect(localStorage.getItem(WIZARD_KEY)).toBeNull();
    cleanupApps();
    document.body.replaceChildren();
    await openApp('/', fakeEnvironmentStudio(BOTH_MISSING));
    await wizardReady();
    expect(firstRunTitle()).toBe(steps().servers.title);
    click(onPage('[data-testid="first-run-dismiss"]'));
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    expect(localStorage.getItem(WIZARD_KEY)).not.toBeNull();
    cleanupApps();
    document.body.replaceChildren();
    const again = await openApp('/', fakeEnvironmentStudio(BOTH_MISSING));
    await studioReady(again);
    await until(() => {
      expect(find('[data-testid="memory"]')).not.toBeNull();
    });
    expect(find('[data-testid="first-run-box"]')).toBeNull();
  });

  it('walks the three screens with the strip following, «Назад» returns to the screen before, and «Готово» ends it', async () => {
    await openApp('/', fakeEnvironmentStudio(BOTH_MISSING));
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-skip"]')).not.toBeNull();
    });
    const current = () =>
      find('[data-testid="first-run-strip"] [aria-current="step"]')?.getAttribute('data-testid');
    const ids = ['local', 'servers', 'agents'] as const;
    expect(current()).toBe('first-run-strip-local');
    expect(find('[data-testid="first-run-back"]'), 'the first screen has no way back').toBeNull();
    for (const at of [1, 2] as const) {
      click(onPage('[data-testid="first-run-skip"]'));
      await until(() => {
        expect(firstRunTitle()).toBe(steps()[ids[at]].title);
      });
      expect(current()).toBe(`first-run-strip-${ids[at]}`);
    }
    expect(text('[data-testid="first-run-primary"]')).toBe(words().done);
    click(onPage('[data-testid="first-run-back"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(steps().servers.title);
    });
    click(onPage('[data-testid="first-run-skip"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(steps().agents.title);
    });
    click(primary());
    await until(() => {
      expect(find('[data-testid="first-run-box"]')).toBeNull();
    });
    expect(localStorage.getItem(WIZARD_KEY)).not.toBeNull();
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

describe('the first-run window and the settings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('a settings link opened over the window hides it and it returns on the same screen when the settings close', async () => {
    const m = await openApp('/', fakeEnvironmentStudio(BOTH_MISSING));
    await wizardReady();
    await until(() => {
      expect(find('[data-testid="first-run-skip"]')).not.toBeNull();
    });
    click(onPage('[data-testid="first-run-skip"]'));
    await until(() => {
      expect(firstRunTitle()).toBe(steps().servers.title);
    });
    await m.router.push({ query: { settings: 'engine' } });
    await settingsReady();
    expect(find('[data-testid="first-run-box"]')).toBeNull();
    pressOnFocus('Escape');
    await atStudio(m);
    await until(() => {
      expect(firstRunTitle()).toBe(steps().servers.title);
    });
  });
});
