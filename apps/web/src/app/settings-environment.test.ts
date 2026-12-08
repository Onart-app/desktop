import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeEnvironmentStudio } from '../testing/environment-studio.ts';
import {
  action,
  inState,
  NEEDS_SYNC,
  openEnvironmentSection,
  state,
  text,
  toasts,
  toastButton,
  toastWith,
  useEnvironmentHarness,
} from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openApp, studioReady } from './settings-harness.ts';

import type { EnvironmentStudio } from '../testing/environment-studio.ts';
import type { EnvironmentStatus, HardwareSummary } from '@onart/contracts';
import { until } from '../testing/until.ts';

useEnvironmentHarness();

/** What the studio reports for ComfyUI's download in these tests: «4,1GB» on the button. */
const SIZE = Math.round(4.1 * 1024 ** 3);

/** The studio's status as it stands, with llama.cpp not downloaded beside it (the fake's install event carries none). */
const withLlama = (studio: EnvironmentStudio): void => {
  studio.setEnvironment({
    ...studio.environment,
    llama: { state: 'not-supplied', pinned: 12327 },
  });
};

/** The section, open on `status` (or on `studio`, which stands at it). */
const open = (
  status: EnvironmentStatus,
  studio: EnvironmentStudio = fakeEnvironmentStudio(status),
) => openEnvironmentSection(studio);

describe('the actions', () => {
  it('installs: the state change is the feedback, the events carry it to installed, no toast on screen', async () => {
    const m = await open({ state: 'not-installed' });
    click(action());
    await inState('installing');
    expect(m.studio.calls).toEqual(['install']);
    m.studio.step(7, { bytes: { done: 1024 ** 3, total: 4 * 1024 ** 3 } });
    // one line under ComfyUI's row only: the step's word, the bytes of the whole install and the percent
    await until(() => {
      expect(text('[data-testid="env-step"]')).toBe(w().web.entities.environment.run.packages);
      expect(text('[data-testid="env-figures"]')).toContain(
        w().web.shared.lib.hubSlot.progress('1,0', '4,0GB'),
      );
      expect(text('[data-testid="env-figures"]')).toContain('25%');
    });
    expect(find('[data-testid="llama-bar"]')).toBeNull();
    m.studio.finish();
    await inState('installed');
    expect(text('[data-testid="engine-version"]')).toBe('v0.40.0');
    expect(find('[data-testid="engine-latest"]')).not.toBeNull();
    expect(find('[data-testid="env-action"]')).toBeNull();
    expect(toasts()).toEqual([]);
  });

  it('a download pressed while the other engine installs says at once that it waits, and starts after that run ends', async () => {
    const m = await open({ state: 'not-installed' });
    click(action());
    await inState('installing');
    withLlama(m.studio);
    await until(() => {
      expect(find('[data-testid="llama-action"]')).not.toBeNull();
    });
    click(onPage('[data-testid="llama-action"]'));
    await until(() => {
      expect(text('[data-testid="engine-row-llama"]')).toContain(
        w().web.entities.environment.waiting,
      );
    });
    expect(find('[data-testid="llama-action"]')).toBeNull();
    expect(m.studio.calls).toEqual(['install']);
    m.studio.finish();
    await until(() => {
      expect(m.studio.calls).toEqual(['install', 'install']);
    });
  });

  it('«Зупинити» on a waiting row takes it out of the line: nothing starts after the other run', async () => {
    const m = await open({ state: 'not-installed' });
    click(action());
    await inState('installing');
    withLlama(m.studio);
    await until(() => {
      expect(find('[data-testid="llama-action"]')).not.toBeNull();
    });
    click(onPage('[data-testid="llama-action"]'));
    await until(() => {
      expect(find('[data-testid="llama-stop"]')).not.toBeNull();
    });
    click(onPage('[data-testid="llama-stop"]'));
    await until(() => {
      expect(find('[data-testid="llama-action"]')).not.toBeNull();
    });
    m.studio.finish();
    await inState('installed');
    expect(m.studio.calls).toEqual(['install']);
  });

  it('stops an install with an undo that installs again', async () => {
    const m = await open({ state: 'not-installed', download: { comfy: SIZE } });
    click(action());
    await inState('installing');
    click(onPage('[data-testid="env-stop"]'));
    await inState('not-installed');
    // the row is back as it was: its download, no bar, no result line
    expect(text('[data-testid="env-action"]')).toBe('4,1GB');
    expect(find('[data-testid="env-bar"]')).toBeNull();
    expect(find('[data-testid="env-reason"]')).toBeNull();
    expect(m.studio.calls).toEqual(['install', 'cancel']);
    expect(toastWith(w().web.widgets.cSettingsEnvironment.installStopped).textContent).toContain(
      w().common.cancel,
    );
    click(toastButton('Встановлення зупинено'));
    await inState('installing');
    expect(m.studio.calls).toEqual(['install', 'cancel', 'install']);
  });

  it('retries a failed install', async () => {
    const m = await open({ state: 'failed', reason: 'x', step: 'venv' });
    click(action());
    await inState('installing');
    expect(m.studio.calls).toEqual(['install']);
  });

  it('copies the failure report', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await open({ state: 'failed', reason: 'exit code 2', step: 'packages' });
    click(onPage('[data-testid="env-copy"]'));
    await until(() => {
      expect(toasts()).toContain(w().web.widgets.cSettingsEnvironment.reportCopied);
    });
    expect(writeText).toHaveBeenCalledWith(
      'Onart: the engine install failed\nstep: packages (7 of 11)\nreason: exit code 2',
    );
  });

  it('stops an idle engine first, then syncs', async () => {
    const studio = fakeEnvironmentStudio(NEEDS_SYNC);
    studio.setEngine({ state: 'ready' });
    const m = await open(NEEDS_SYNC, studio);
    click(action());
    await inState('installing');
    expect(m.studio.calls).toEqual(['stopEngine', 'sync']);
  });

  it('does not stop an engine that is not running', async () => {
    const m = await open(NEEDS_SYNC);
    click(action());
    await inState('installing');
    expect(m.studio.calls).toEqual(['sync']);
  });
});

describe('what the section says of the PC', () => {
  const NONE: HardwareSummary = {
    build: 'cpu',
    tier: 'none',
    budgetMb: null,
    device: null,
    warnings: [],
  };

  it('reads the hardware afresh as it opens and, with no card, says so and offers the server, never the download', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.setHardware(NONE);
    const m = await open({ state: 'not-installed' }, studio);
    await until(() => {
      expect(text('[data-testid="env-hardware"]')).toContain(
        w().web.entities.environment.hardware.titleNone,
      );
    });
    expect(studio.hardwareReads).toBeGreaterThan(0);
    expect(text('[data-testid="env-connect-server"]')).toBe(w().common.connectServer);
    expect(find('[data-testid="env-action"]')).toBeNull();
    click(onPage('[data-testid="env-connect-server"]'));
    await until(() => {
      expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    });
    expect(m.studio.calls).toEqual([]);
  });

  it('a good PC has no block of its own: each engine’s own row holds its button', async () => {
    await open({ state: 'not-installed', llama: { state: 'not-supplied', pinned: 12327 } });
    await until(() => {
      expect(find('[data-testid="engine-row-comfy"] [data-testid="env-action"]')).not.toBeNull();
    });
    expect(find('[data-testid="env-hardware"]')).toBeNull();
    expect(find('[data-testid="engine-row-llama"] [data-testid="llama-action"]')).not.toBeNull();
  });

  it('reads an engine deleted by hand as not installed again, with the download', async () => {
    const studio = fakeEnvironmentStudio(NEEDS_SYNC);
    const m = await openApp('/', studio);
    await studioReady(m);
    // the files go while the studio runs: no event announces it, the section's opening reads the status
    studio.environment = { state: 'not-installed', download: { comfy: SIZE } };
    await m.router.push({ query: { settings: 'engine' } });
    await until(() => {
      expect(state()).toBe('not-installed');
    });
    expect(action().textContent.trim()).toBe('4,1GB');
  });
});
describe('the engine status unread', () => {
  it('keeps the models’ and the engine’s folders on the page while the status fails: a broken engine is when its folder is changed', async () => {
    const studio = fakeEnvironmentStudio();
    studio.failStatus(true);
    await open({ state: 'not-installed' }, studio);
    await until(() => {
      expect(find('[data-testid="settings-error"]')).not.toBeNull();
    });
    expect(find('[data-testid="folder-engine-field"]')).not.toBeNull();
    expect(find('[data-testid="folder-models-field"]')).not.toBeNull();
  });
});

describe('a failed install, in words with its way out', () => {
  const failed = (failure: { kind: string; way: string }): EnvironmentStatus =>
    ({
      state: 'failed',
      reason: 'ENOSPC: no space left',
      step: 'packages',
      failure,
    }) as EnvironmentStatus;

  it('words the reason, keeps the studio’s English line off the screen and offers the retry', async () => {
    const m = await open(failed({ kind: 'disk-full', way: 'free-space' }));
    expect(text('[data-testid="env-failure"]')).toBe(w().web.entities.environment.failure.diskFull);
    expect(text('[data-testid="env-way"]')).toBe(w().web.entities.environment.ways.freeSpace);
    expect(find('[data-testid="env-reason"]')).toBeNull();
    expect(document.body.textContent).not.toContain('ENOSPC');
    click(action());
    await inState('installing');
    expect(m.studio.calls).toEqual(['install']);
  });

  it('«Обрати теку» is the way out of a folder that cannot be written, and puts the caret in the engine’s folder of the same block', async () => {
    await open(failed({ kind: 'blocked', way: 'other-folder' }));
    click(onPage('[data-testid="env-way-folder"]'));
    await until(() => {
      expect(document.activeElement).toBe(onPage('[data-testid="folder-engine-field"] input'));
    });
  });

  it('a refusal of the installer names its way out too', async () => {
    const m = await open({ state: 'not-installed' });
    m.studio.refuseNext({
      code: 'INVALID_INPUT',
      data: { problems: [{ kind: 'space', drive: 'E:', needGb: 6 }] },
    });
    click(action());
    await until(() => {
      expect(text('[data-testid="env-refusal"]')).toBe(
        w().web.entities.environment.problems.space('E:', '6GB'),
      );
    });
    expect(text('[data-testid="env-way"]')).toBe(w().web.entities.environment.ways.freeSpace);
  });
});
