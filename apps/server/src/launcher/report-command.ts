import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  LLAMA_EXE,
  LLAMA_FOLDER,
  makeDiskProbe,
  makeHardwareProbe,
  makeLlamaBuildReader,
  makeOsMemoryProbe,
  openReportDatabase,
  readReportJobs,
  STUDIO_DATABASE_FILE,
  systemClock,
  writeReport,
} from '@onart/infra';

import { loadConfig, parseConfigFile, studioConfigOf } from '../config.ts';
import { engineHomeOf, enginesRootOf } from '../engine-home.ts';
import { TRANSFER_TABLE } from '../transfer-table.ts';

import type { ConfigOverrides, StudioConfig } from '../config.ts';
import type { RuntimeLayout } from '../runtime-layout.ts';
import type { HardwareFacts, ReportConfigState, ReportWritten } from '@onart/contracts';

/** What the launcher's `report` reads the PC through; the real probes unless a test brings its own. */
export interface ReportProbes {
  readonly hardware?: (engineHome: string) => Promise<HardwareFacts | null>;
  readonly llamaBuild?: (exe: string) => Promise<number | undefined>;
}

/** One read of the PC: PowerShell for the adapters, nvidia-smi, `node:os` and the engine's drive. */
const probeHardware = (engineHome: string): Promise<HardwareFacts | null> =>
  makeHardwareProbe({
    engineHome: () => engineHome,
    memory: makeOsMemoryProbe(),
    disks: makeDiskProbe(),
  }).read();

/**
 * The configuration the report is gathered over, and whether it was read: a studio that does not start is what the report is for,
 * so a `config.json` that is missing or broken gives the defaults and `unreadable`, never a failure.
 */
const reportConfigOf = async (
  overrides: ConfigOverrides,
  layout: RuntimeLayout,
): Promise<{ config: StudioConfig; state: ReportConfigState }> => {
  const dataDir = layout.resolveDataDir(overrides.dataDir);
  if (existsSync(join(dataDir, 'config.json'))) {
    try {
      return { config: await loadConfig({ ...overrides, dataDir }, layout), state: 'read' };
    } catch {
      // a broken file is what the report says below; it goes on over the defaults
    }
  }
  const defaults = parseConfigFile({});
  if (!defaults.success) throw new Error('the default configuration is invalid');
  return {
    config: studioConfigOf({ data: defaults.data, ignored: [] }, dataDir, overrides, layout),
    state: 'unreadable',
  };
};

/**
 * `studio report [--out <folder>] [--data-dir <dir>]`: the support report gathered from the data folder's files with no studio
 * needed (the shell's tray item and `onart report` run it): its logs, the engine's record, llama.cpp's `--version`, one read of the
 * hardware, and the jobs read from the database opened read-only, so a studio that runs beside it is never waited on. The file goes
 * to `out`, else the PC's Downloads. A `config.json` that cannot be read does not stop it: the report says so.
 */
export const reportCommand = async (
  overrides: ConfigOverrides,
  layout: RuntimeLayout,
  out: string | undefined,
  probes: ReportProbes = {},
): Promise<ReportWritten> => {
  const { config, state } = await reportConfigOf(overrides, layout);
  const engineHome = engineHomeOf(config, layout);
  const exe = join(enginesRootOf(config, layout), LLAMA_FOLDER, LLAMA_EXE);
  const db = openReportDatabase(join(config.dataDir, STUDIO_DATABASE_FILE));
  try {
    return await writeReport(
      {
        dataDir: config.dataDir,
        engineHome,
        config: state,
        app: { version: layout.version, build: layout.build },
        table: TRANSFER_TABLE,
        hardware: () => (probes.hardware ?? probeHardware)(engineHome),
        llamaBuild: () =>
          probes.llamaBuild === undefined
            ? makeLlamaBuildReader({ exe })()
            : probes.llamaBuild(exe),
        jobs: db === undefined ? () => [] : readReportJobs(db),
        clock: systemClock,
      },
      out,
    );
  } finally {
    db?.close();
  }
};
