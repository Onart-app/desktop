import { base } from './api-base.ts';
import { ReportExportInputSchema, ReportPreviewSchema, ReportStatusSchema } from './report.ts';

/**
 * The `report` group («Звіт для підтримки», the last row of «Застосунок»): one file with the app's logs, the versions, the hardware
 * and the recent jobs and errors, for a friend who met a fault to send on. It reads files and the database and changes nothing of the
 * studio; it never waits on a job, an export or an import. Another device calls it with the settings right.
 */
export const reportProcedures = {
  /** What the file would hold, listed before it is written: each log with its weight and cut, the versions, the hardware, the jobs' count, the weight. Changes nothing. */
  preview: base.output(ReportPreviewSchema),
  /**
   * Writes the report as an act of its own: to `folder`, else the PC's Downloads; a device that is not this PC names no folder, and its
   * file waits for one download (`GET /report/<id>`, the `download` of the `done` status). Answers `running`; `report.status` follows
   * it. `CONFLICT` (`reason: 'running'`) while another report is written; `FORBIDDEN` for a folder named from another device.
   */
  export: base.input(ReportExportInputSchema).output(ReportStatusSchema),
  /** Where the report stands. Changes nothing. */
  status: base.output(ReportStatusSchema),
};
