import { makeGetSystemStatus } from '@onart/core';
import { makeOsCpuProbe, systemClock } from '@onart/infra';

import { maintenanceOf } from './settings-agent.ts';

import type { RouterContext } from './router-context.ts';
import type {
  DiskStatus,
  EngineStatus,
  GpuStatus,
  HardwareSummary,
  MaintenanceStatus,
  MemoryStatus,
  QueueStatus,
} from '@onart/contracts';
import type { StatusSources } from '@onart/core';

/**
 * What `system.status` reads: the engine supervisor's state, the scheduler's counters, the
 * GPU as nvidia-smi sees it, the PC's RAM (a plain `node:os` read), the user's maintenance switch, the free space of the drives the studio writes to
 * and what the PC runs locally (the last read of the hardware, never a fresh one).
 */
const makeStatusSources = (live: {
  engine: () => EngineStatus;
  queue: () => QueueStatus;
  gpu: () => Promise<GpuStatus | null>;
  memory: () => MemoryStatus | null;
  maintenance: () => MaintenanceStatus | null;
  cpu: () => number | null;
  disks: () => Promise<DiskStatus[]>;
  hardware: () => Promise<HardwareSummary | undefined>;
}): StatusSources => live;

/** The PC's CPU load probe (`node:os`), sampled between status answers. */
const cpuProbe = makeOsCpuProbe();

/** The `system.status` use case over the engine, the queue, the GPU probe and the disk reader. */
export const buildStatus = ({
  layout,
  setup,
  scheduler,
  gpu,
  memory,
  readDisks,
  settings,
  hardware,
}: Pick<
  RouterContext,
  'layout' | 'setup' | 'scheduler' | 'gpu' | 'memory' | 'readDisks' | 'settings' | 'hardware'
>) =>
  makeGetSystemStatus({
    version: layout.version,
    clock: systemClock,
    sources: makeStatusSources({
      engine: setup.status,
      queue: scheduler.status,
      gpu: () => gpu.read(),
      memory: () => memory.read(),
      cpu: () => cpuProbe.read(),
      maintenance: () => maintenanceOf(settings.config()),
      disks: readDisks,
      hardware: hardware.summary,
    }),
  });
