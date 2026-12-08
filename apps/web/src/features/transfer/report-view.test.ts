import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { REPORT_PREVIEW } from '../../testing/report-studio.ts';
import { reportLine, reportRows } from './report-view.ts';

const FILE = { win: 'D:\\Downloads\\Onart-report-2026-12-08-1432.zip', wsl: '/mnt/d/x.zip' };

describe('the report ask', () => {
  it('says a cut log in its own place and leaves out a part the PC does not write', () => {
    const [logs] = reportRows(REPORT_PREVIEW);
    const parts = w().web.features.transfer.report.parts;
    expect(logs?.names).toEqual([
      parts.studio,
      `${parts.engine}: ${w().web.features.transfer.report.cut('8,0MB', '212MB')}`,
    ]);
  });
});

describe('the report line', () => {
  it('names the file of a report written to a folder, and the file only for one the browser took', () => {
    const written = reportLine({ state: 'done', file: FILE, bytes: 1024 ** 2, download: null });
    expect(written).toMatchObject({ kind: 'done', file: FILE.win });
    const taken = reportLine({ state: 'done', file: FILE, bytes: 1024 ** 2, download: 'rpt_1' });
    expect(taken).toMatchObject({ kind: 'done' });
    expect(taken).not.toHaveProperty('file');
    expect(taken).toMatchObject({
      text: expect.stringContaining('Onart-report-2026-12-08-1432.zip') as string,
    });
    expect(taken).toMatchObject({ text: expect.not.stringContaining('Downloads') as string });
  });

  it('says why a report failed by its cause', () => {
    const table = w().web.features.transfer;
    expect(reportLine({ state: 'failed', reason: 'x', cause: 'room' })).toMatchObject({
      kind: 'failed',
      text: table.failed.room,
    });
    expect(reportLine({ state: 'failed', reason: 'x', cause: 'read' })).toMatchObject({
      text: table.report.failed.read,
    });
  });
});
