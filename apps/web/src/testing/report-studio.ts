import { fakeSettingsStudio, shareSettings } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type { ReportExportInput, ReportPreview, ReportStatus } from '@onart/contracts';

/** A studio that answers the support report's three procedures and `settings.openFolder`, for tests of the report row. */
export interface ReportStudio extends SettingsStudio {
  /** The input of every `report.export`, in order. */
  exports: ReportExportInput[];
  /** The path of every `settings.openFolder`, in order. */
  opened: string[];
  /** The report's state moves on: `report.status` answers `next` from now on and the studio sends the event. */
  announce: (next: ReportStatus) => void;
}

/** What a PC with one cut log would put in a report. */
export const REPORT_PREVIEW: ReportPreview = {
  logs: [
    {
      family: 'studio',
      part: 'studio',
      files: ['studio.log'],
      bytes: 1024 ** 2,
      kept: 1024 ** 2,
      cut: false,
    },
    {
      family: 'engine',
      part: 'engine',
      files: ['engine.log', 'engine.log.1'],
      bytes: 212 * 1024 ** 2,
      kept: 8 * 1024 ** 2,
      cut: true,
    },
  ],
  versions: {
    app: '0.8.4',
    build: 'abc1234',
    comfyui: null,
    python: null,
    torch: null,
    cuda: null,
    llama: null,
    driver: null,
  },
  hardware: null,
  jobs: { count: 214, failed: 3, days: 7 },
  bytes: 4.5 * 1024 ** 2,
};

/** A settings studio whose report is `preview` and which has not written one yet. */
export function fakeReportStudio(preview: ReportPreview = REPORT_PREVIEW): ReportStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  let current: ReportStatus = { state: 'idle' };
  let eventId = 900;
  const exports: ReportExportInput[] = [];
  const opened: string[] = [];
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    settings: {
      ...client.settings,
      openFolder: ({ path }: { path: string }) => {
        opened.push(path);
        return Promise.resolve({ path: { win: path, wsl: path } });
      },
    },
    report: {
      preview: () => Promise.resolve(preview),
      status: () => Promise.resolve(current),
      export: (input: ReportExportInput) => {
        exports.push(input);
        return Promise.resolve(current);
      },
    },
  } as unknown as StudioClient;
  const studio: ReportStudio = {
    ...base,
    exports,
    opened,
    announce: (next) => {
      current = next;
      eventId += 1;
      feed.emit({ id: eventId, type: 'report.status', at: '2026-12-08T14:32:00.000Z', data: next });
    },
  };
  shareSettings(studio, base);
  return studio;
}
