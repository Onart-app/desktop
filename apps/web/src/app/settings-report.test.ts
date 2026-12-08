import { describe, expect, it, vi } from 'vitest';

import { fakeReportStudio } from '../testing/report-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import {
  find,
  onPage,
  openApp,
  setHost,
  settingsReady,
  useSectionHarness,
} from './settings-harness.ts';

import type { ReportStudio } from '../testing/report-studio.ts';

useSectionHarness();

const WRITTEN = {
  win: 'D:\\Downloads\\Onart-report-2026-12-08-1432.zip',
  wsl: '/mnt/d/Downloads/x.zip',
};

/** «Застосунок» drawn on a studio with the report row, the ask open over it and its «Експорт» pressed. */
async function exportReport(studio: ReportStudio): Promise<void> {
  await openApp('/settings/app', studio);
  await settingsReady();
  await until(() => {
    expect(find('[data-testid="report-export"]')).not.toBeNull();
  });
  click(onPage('[data-testid="report-export"]'));
  await until(() => {
    expect(find('[data-testid="report-confirm"]')).not.toBeNull();
  });
  click(onPage('[data-testid="report-confirm"]'));
  await until(() => {
    expect(studio.exports).toHaveLength(1);
  });
}

describe('the support report row of «Застосунок»', () => {
  it('writes the report to the PC and names the file with a way to its folder', async () => {
    const studio = fakeReportStudio();
    await exportReport(studio);
    expect(studio.exports).toEqual([{}]);

    studio.announce({ state: 'done', file: WRITTEN, bytes: 4_718_592, download: null });
    await until(() => {
      expect(find('[data-testid="act-row-done"]')?.textContent).toContain(WRITTEN.win);
    });
    click(onPage('[data-testid="act-row-reveal"]'));
    await until(() => {
      expect(studio.opened).toEqual(['D:\\Downloads']);
    });
  });

  it('hands another device with the right the file as a download, with no way to a folder', async () => {
    setHost('192.168.1.20');
    const studio = fakeReportStudio();
    studio.settings = {
      ...studio.settings,
      remote: {
        rights: { generate: true, models: true, engine: false, settings: true, destroy: false },
      },
    };
    const hrefs: (string | null)[] = [];
    const press = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      hrefs.push(this.getAttribute('href'));
    });
    try {
      await exportReport(studio);
      studio.announce({ state: 'done', file: WRITTEN, bytes: 4_718_592, download: 'rpt_1' });
      await until(() => {
        expect(hrefs).toEqual(['/report/rpt_1']);
      });
      expect(find('[data-testid="act-row-reveal"]')).toBeNull();
    } finally {
      press.mockRestore();
    }
  });

  it('draws no button on a device without the settings right', async () => {
    setHost('192.168.1.20');
    const studio = fakeReportStudio();
    await openApp('/settings/app', studio);
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="settings-report"]')).not.toBeNull();
    });
    expect(find('[data-testid="report-export"]')).toBeNull();
  });
});
