import type { Clock, StatusSources } from './ports.ts';
import type { GpuStatus, SystemStatus } from '@onart/contracts';

/** What `makeGetSystemStatus` needs: the running version, the clock and the live sources. */
export interface GetSystemStatusDeps {
  version: string;
  clock: Clock;
  sources: StatusSources;
}

/** The reading's list of cards becomes the status's own field, beside the diffusion card's `gpu`. */
const gpuFields = (reading: GpuStatus | null): Pick<SystemStatus, 'gpu' | 'cards'> => {
  if (reading === null) {
    return { gpu: null };
  }
  const { cards, ...gpu } = reading;
  return cards === undefined ? { gpu } : { gpu, cards };
};

/** Answers `system.status` and `onart status`. */
export type GetSystemStatus = () => Promise<SystemStatus>;

/**
 * Builds the `system.status` use case. The start time is taken once, when the studio wires
 * it, so every answer reports the same `startedAt`.
 */
export const makeGetSystemStatus = ({
  version,
  clock,
  sources,
}: GetSystemStatusDeps): GetSystemStatus => {
  const startedAt = clock.now().toISOString();
  return async () => {
    // the GPU first: the hardware summary judges against the memory this reading has just confirmed
    const reading = await sources.gpu();
    const hardware = await sources.hardware();
    return {
      version,
      startedAt,
      engine: sources.engine(),
      queue: sources.queue(),
      ...gpuFields(reading),
      memory: sources.memory(),
      cpuLoadPct: sources.cpu(),
      maintenance: sources.maintenance(),
      ...(hardware === undefined ? {} : { hardware }),
      disks: await sources.disks(),
    };
  };
};
