import { SystemStatusSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFakeMemory, makeFixedClock, makeIdleStatusSources } from '../../testing/index.ts';
import { makeGetSystemStatus } from './get-system-status.ts';

import type { HardwareSummary } from '@onart/contracts';

describe('makeGetSystemStatus', () => {
  it('reports the version, the start time taken once and the live sources', async () => {
    const clock = makeFixedClock('2026-10-16T10:00:00.000Z');
    const getStatus = makeGetSystemStatus({
      version: '1.2.3',
      clock,
      sources: makeIdleStatusSources('stub'),
    });
    clock.set('2026-10-16T11:00:00.000Z');

    const status = await getStatus();

    expect(SystemStatusSchema.parse(status)).toEqual(status);
    expect(status.version).toBe('1.2.3');
    expect(status.startedAt).toBe('2026-10-16T10:00:00.000Z');
    expect(status.engine).toEqual({ kind: 'stub', state: 'stopped', model: null });
    expect(status.gpu).toBeNull();
    expect(status.memory).toBeNull();
    expect(status.cpuLoadPct).toBeNull();
    expect(status.disks).toEqual([]);
  });

  it('reports the PC memory the memory source reads, afresh on every answer', async () => {
    const memory = makeFakeMemory({ totalMb: 65_536, freeMb: 30_000 });
    const getStatus = makeGetSystemStatus({
      version: '1.2.3',
      clock: makeFixedClock('2026-10-16T10:00:00.000Z'),
      sources: { ...makeIdleStatusSources('stub'), memory: () => memory.read() },
    });

    expect((await getStatus()).memory).toEqual({ totalMb: 65_536, freeMb: 30_000 });
    memory.reading = { totalMb: 65_536, freeMb: 12_000 };
    const second = await getStatus();
    expect(SystemStatusSchema.parse(second)).toEqual(second);
    expect(second.memory).toEqual({ totalMb: 65_536, freeMb: 12_000 });
    expect(memory.reads).toBe(2);
  });

  it('carries the hardware summary when the source has one and leaves the field out while it has none', async () => {
    const source: { summary?: HardwareSummary } = {};
    const getStatus = makeGetSystemStatus({
      version: '1.2.3',
      clock: makeFixedClock('2026-10-16T10:00:00.000Z'),
      sources: {
        ...makeIdleStatusSources('stub'),
        hardware: () => Promise.resolve(source.summary),
      },
    });

    expect(await getStatus()).not.toHaveProperty('hardware');
    source.summary = { build: 'cu130', tier: 'good', budgetMb: 24_576, device: null, warnings: [] };
    const status = await getStatus();
    expect(SystemStatusSchema.parse(status)).toEqual(status);
    expect(status.hardware).toEqual(source.summary);
  });

  it('reports the CPU load the cpu source reads, afresh on every answer', async () => {
    let load: number | null = 12;
    const getStatus = makeGetSystemStatus({
      version: '1.2.3',
      clock: makeFixedClock('2026-10-16T10:00:00.000Z'),
      sources: { ...makeIdleStatusSources('stub'), cpu: () => load },
    });

    expect((await getStatus()).cpuLoadPct).toBe(12);
    load = null;
    const second = await getStatus();
    expect(SystemStatusSchema.parse(second)).toEqual(second);
    expect(second.cpuLoadPct).toBeNull();
  });
});
