import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeUpdateStudio, statusWith } from '../testing/update-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { cleanupApps, find, onPage, openApp, useSectionHarness } from './settings-harness.ts';

useSectionHarness();

const NOTES = '## Українська\n- uk note\n\n## English\n- en note\n';
const modal = (): HTMLElement | null => find('[data-testid="update-modal"]');

describe('the update modal', () => {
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

  it('«Оновити» starts the update the row starts, and closes the notice for good', async () => {
    const studio = fakeUpdateStudio(statusWith('0.2.0', ''));
    await openApp('/', studio);
    await until(() => {
      expect(modal()).not.toBeNull();
    });
    // no notes: the version alone
    expect(find('[data-testid="update-modal-notes"]')).toBeNull();
    click(onPage('[data-testid="update-modal-install"]'));
    await until(() => {
      expect(studio.applies()).toBe(1);
      expect(modal()).toBeNull();
    });
  });
});
