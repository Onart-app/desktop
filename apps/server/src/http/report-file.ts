import { readFile } from 'node:fs/promises';

import {
  AppError,
  DEFAULT_REMOTE_RIGHTS,
  isRecord,
  remoteDoorOf,
  RIGHT_OFF_REASON,
} from '@onart/contracts';

import { callerOf, peerOf } from './remote-guard.ts';

/** The procedure whose door the download keeps. */
const REPORT_PROCEDURE = 'report.export';

import type { ReportRoutes } from '../report.ts';
import type { RemoteRights } from '@onart/contracts';
import type { Handler } from 'hono';

/** A file read that found no file: nothing to serve, as an id the studio does not hold. */
const gone = (error: unknown): undefined => {
  if (isRecord(error) && error.code === 'ENOENT') return undefined;
  throw error;
};

/** What `GET /report/<id>` serves from. */
export interface ReportFileDeps {
  readonly find: ReportRoutes['reportDownload'];
  /** What other devices may do now: the report is theirs only with the settings right. */
  readonly rights?: (() => RemoteRights) | undefined;
}

/**
 * `GET /report/<id>`: the support report another device asked for, as a download (`Content-Disposition: attachment`), for as long as
 * its life lasts: a read changes nothing, and the file is removed when the life ends (`makeReportDownloads`). A device without the
 * settings right is refused, as its `report.export` was; an id the studio does not hold, or whose file is gone, is `NOT_FOUND`.
 * The file is read whole.
 */
export const reportFileHandler =
  ({ find, rights }: ReportFileDeps): Handler =>
  async (c) => {
    const caller = callerOf(c.req, peerOf(c.env));
    // the download is the export's file: the same door as `report.export`'s, from the one table
    const door = remoteDoorOf(REPORT_PROCEDURE);
    const now = rights?.() ?? DEFAULT_REMOTE_RIGHTS;
    if (caller.remote && door !== 'open' && (door === 'pc' || !now[door])) {
      throw new AppError('FORBIDDEN', `${REPORT_PROCEDURE} is switched off for other devices`, {
        details: { procedure: REPORT_PROCEDURE, reason: RIGHT_OFF_REASON, right: door },
      });
    }
    const report = find(c.req.param('id') ?? '');
    const bytes = report === undefined ? undefined : await readFile(report.file).catch(gone);
    if (report === undefined || bytes === undefined) {
      throw new AppError('NOT_FOUND', 'No report is served under this id: its life ended');
    }
    return new Response(bytes, {
      headers: {
        'content-type': 'application/zip',
        'content-length': String(bytes.length),
        'content-disposition': `attachment; filename="${report.name}"`,
        'cache-control': 'no-store',
      },
    });
  };
