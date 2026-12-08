import { f, w } from '../../shared/i18n/index.ts';
import { percentOfBytes } from '../../shared/lib/index.ts';

import type { TransferLine } from './transfer-view.ts';
import type {
  HardwareFacts,
  ReportCause,
  ReportLog,
  ReportLogPart,
  ReportPreview,
  ReportStatus,
} from '@onart/contracts';

/** One row of the report's ask: what the file holds of one kind, its fact at the right and the names under it. */
export interface ReportRow {
  readonly key: 'logs' | 'versions' | 'hardware' | 'jobs';
  readonly name: string;
  readonly meta: readonly string[];
  readonly names: readonly string[];
}

const words = () => w().web.features.transfer;

/** The Windows a build number belongs to; other systems by their platform's name. */
function systemName(os: HardwareFacts['os']): string {
  if (os.platform === 'win32') {
    return os.build !== null && os.build >= 22000 ? 'Windows 11' : 'Windows 10';
  }
  return os.platform === 'darwin' ? 'macOS' : os.platform === 'linux' ? 'Linux' : os.platform;
}

/** The hardware row's facts: the first video adapter with its memory, the PC's memory and its system; none for a PC that could not be read. */
function hardwareFacts(hardware: ReportPreview['hardware']): string[] {
  if (hardware === null) {
    return [];
  }
  const gpu = hardware.gpus[0];
  return [
    ...(gpu === undefined
      ? []
      : [gpu.vramMb === null ? gpu.name : `${gpu.name} ${f().wholeGb(gpu.vramMb / 1024)}`]),
    ...(hardware.ramMb === null ? [] : [f().wholeGb(hardware.ramMb / 1024)]),
    systemName(hardware.os),
  ];
}

/** The logs the report keeps, folded by the part of Onart that writes them; a part with a cut family says what stays of what lies on disk. */
function logNames(logs: readonly ReportLog[]): string[] {
  const parts = words().report.parts;
  const names: string[] = [];
  for (const part of Object.keys(parts) as ReportLogPart[]) {
    const own = logs.filter((one) => one.part === part);
    if (own.length === 0) {
      continue;
    }
    if (own.some((one) => one.cut)) {
      const kept = own.reduce((sum, one) => sum + one.kept, 0);
      const whole = own.reduce((sum, one) => sum + one.bytes, 0);
      names.push(`${parts[part]}: ${words().report.cut(f().mb(kept), f().mb(whole))}`);
    } else {
      names.push(parts[part]);
    }
  }
  return names;
}

/** The four rows of the ask, from what the studio says the file would hold. */
export function reportRows(preview: ReportPreview): ReportRow[] {
  const table = words().report;
  return [
    {
      key: 'logs',
      name: table.logs,
      meta: [f().mb(preview.logs.reduce((sum, one) => sum + one.kept, 0))],
      names: logNames(preview.logs),
    },
    { key: 'versions', name: table.versions, meta: [table.versionsHint], names: [] },
    { key: 'hardware', name: table.hardware, meta: hardwareFacts(preview.hardware), names: [] },
    {
      key: 'jobs',
      name: table.jobs,
      meta: [table.jobsHint(preview.jobs.count, preview.jobs.days)],
      names: [],
    },
  ];
}

/** The foot of the ask: the file's weight. */
export const reportSum = (preview: ReportPreview): string[] => [f().mb(preview.bytes)];

/** The file's own name, the last part of its path. */
const fileNameOf = (path: string): string => path.split(/[\\/]/).at(-1) ?? path;

/** The words of why a report was not written. */
function failedText(cause: ReportCause): string {
  const table = words();
  return cause === 'room' ? table.failed.room : table.report.failed[cause];
}

/**
 * The line under the row from where the report stands. A report written to a folder of this PC names the file and, on this PC, can be shown in its folder; one that
 * waited for a download (the device that asked is not this PC) says the browser has it.
 */
export function reportLine(status: ReportStatus | undefined): TransferLine {
  if (status === undefined || status.state === 'idle') {
    return { kind: 'none' };
  }
  if (status.state === 'running') {
    return {
      kind: 'progress',
      value: status.bytes === 0 ? null : status.bytesDone / status.bytes,
      step: words().report.gathering,
      figures: words().progress.bytes(f().mb(status.bytesDone), f().mb(status.bytes)),
      percent:
        status.bytes === 0 ? '' : f().percent(percentOfBytes(status.bytesDone, status.bytes)),
    };
  }
  if (status.state === 'failed') {
    return { kind: 'failed', text: failedText(status.cause) };
  }
  return status.download === null
    ? {
        kind: 'done',
        text: words().done.exported(f().mb(status.bytes), status.file.win),
        file: status.file.win,
      }
    : {
        kind: 'done',
        text: words().report.downloaded(f().mb(status.bytes), fileNameOf(status.file.win)),
      };
}
