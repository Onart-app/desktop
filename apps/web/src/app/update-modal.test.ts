import { describe, expect, it } from 'vitest';

import { f, w } from '../shared/i18n/index.ts';
import { fakeUpdateStudio, statusWith } from '../testing/update-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { cleanupApps, find, onPage, openApp, useSectionHarness } from './settings-harness.ts';

import type { UpdateAct, UpdateStatus } from '@onart/contracts';

useSectionHarness();

const NOTES = '## Українська\n- uk note\n\n## English\n- en note\n';
const modal = (): HTMLElement | null => find('[data-testid="update-modal"]');
const barButton = (): HTMLElement => onPage('[data-testid="top-bar-update"]');

/** The status of an act of the same release (`statusWith`'s 0.2.0). */
const acting = (act: UpdateAct): UpdateStatus => ({ ...statusWith('0.2.0', NOTES), act });

/** The status the new process tells after the update: no newer release, the act at its end. */
const updated = (): UpdateStatus => ({
  ...statusWith('0.2.0', NOTES),
  running: '0.2.0',
  available: null,
  act: { state: 'updated', from: '0.1.0', to: '0.2.0' },
});

describe('the update window', () => {
  it('opens once per version with the notes of the device’s language, and a newer version opens it again', async () => {
    const studio = fakeUpdateStudio(statusWith('0.2.0', NOTES));
    await openApp('/', studio);
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    expect(modal()?.textContent).toContain(w().web.widgets.cSettingsUpdate.version('0.2.0'));
    expect(onPage('[data-testid="update-modal-notes"]').textContent).toContain('uk note');
    expect(onPage('[data-testid="update-modal-notes"]').textContent).not.toContain('en note');

    click(onPage('[data-testid="update-modal-later"]'));
    await until(() => {
      expect(modal()).toBeNull();
    });
    // the same version stays quiet after a reload of the page, a newer one speaks
    cleanupApps();
    const again = fakeUpdateStudio(statusWith('0.2.0', NOTES));
    await openApp('/', again);
    await until(() => {
      expect(find('.p-studio')).not.toBeNull();
    });
    expect(modal()).toBeNull();
    again.announce(statusWith('0.3.0', '- no sections'));
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    expect(onPage('[data-testid="update-modal-notes"]').textContent).toContain('no sections');
  });

  it('«Оновити» starts the update and the window stays open through every step of the act and after a failure', async () => {
    const studio = fakeUpdateStudio(statusWith('0.2.0', NOTES));
    await openApp('/', studio);
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    click(onPage('[data-testid="update-modal-install"]'));
    await until(() => {
      expect(studio.applies()).toBe(1);
    });
    expect(modal()).not.toBeNull();

    studio.announce(acting({ state: 'downloading', received: 42, total: 100 }));
    await until(() => {
      expect(onPage('[data-testid="update-modal-act"]').textContent).toContain(f().percent(42));
    });
    expect(find('[data-testid="update-modal-install"]')).toBeNull();
    expect(find('[data-testid="update-modal-cancel"]')).not.toBeNull();

    studio.announce(acting({ state: 'failed', stage: 'downloading', reason: 'no-room' }));
    await until(() => {
      expect(find('[data-testid="update-modal-retry"]')).not.toBeNull();
    });
    expect(modal()).not.toBeNull();
    expect(find('[data-testid="update-modal-act"]')).toBeNull();
  });

  it('the top bar’s button, grey with the percent while the act runs, opens the window again with the progress', async () => {
    const studio = fakeUpdateStudio(statusWith('0.2.0', NOTES));
    await openApp('/', studio);
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    click(onPage('[data-testid="update-modal-later"]'));
    await until(() => {
      expect(modal()).toBeNull();
    });

    studio.announce(acting({ state: 'downloading', received: 42, total: 100 }));
    await until(() => {
      expect(barButton().textContent).toContain(w().web.widgets.cTopBar.updating);
    });
    expect(barButton().textContent).toContain(f().percent(42));
    expect(barButton().hasAttribute('disabled')).toBe(false);
    expect(modal()).toBeNull();

    click(barButton());
    await until(() => {
      expect(onPage('[data-testid="update-modal-act"]').textContent).toContain(f().percent(42));
    });
  });

  it('after the restart «Оновлено до …» opens once per version on this device, with the news the act kept', async () => {
    const studio = fakeUpdateStudio(statusWith('0.2.0', NOTES));
    await openApp('/', studio);
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    studio.announce(acting({ state: 'copying' }));
    await until(() => {
      expect(find('[data-testid="update-modal-act"]')).not.toBeNull();
    });

    // the studio restarted on the new version: this device’s first start on it
    cleanupApps();
    await openApp('/', fakeUpdateStudio(updated()));
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    expect(modal()?.textContent).toContain(w().web.widgets.cSettingsUpdate.act.updated('0.2.0'));
    expect(onPage('[data-testid="update-modal-notes"]').textContent).toContain('uk note');
    click(onPage('[data-testid="update-modal-done"]'));
    await until(() => {
      expect(modal()).toBeNull();
    });

    cleanupApps();
    await openApp('/', fakeUpdateStudio(updated()));
    await until(() => {
      expect(find('.p-studio')).not.toBeNull();
    });
    expect(modal()).toBeNull();
  });
});
