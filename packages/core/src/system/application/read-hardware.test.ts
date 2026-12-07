import { HardwareReportSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFixedClock } from '../testing/index.ts';
import { HARDWARE_CLASSES, fakeHardwareProbe } from '../testing/hardware.ts';
import { HARDWARE_REFRESH_WINDOW_MS, makeReadHardware } from './read-hardware.ts';

import type { InstalledTorch } from '../domain/local-diffusion.ts';
import type { ReadHardwareDeps } from './read-hardware.ts';
import type { HardwareFacts, ModelFit } from '@onart/contracts';

const START = '2026-11-01T10:00:00.000Z';
const secondsLater = (seconds: number): string =>
  new Date(Date.parse(START) + seconds * 1000).toISOString();

/** Two models: one that always fits and one that fits only a GPU of 20 GiB or more. */
const judge: ReadHardwareDeps['judge'] = ({ gpuTotalMb }): readonly ModelFit[] => [
  { model: 'small', variant: 'q4', fit: gpuTotalMb === null ? 'unknown' : 'full' },
  {
    model: 'large',
    variant: 'bf16',
    fit: gpuTotalMb === null ? 'unknown' : gpuTotalMb >= 20_000 ? 'full' : 'partial',
  },
];

const setup = (facts: HardwareFacts | null, more: Partial<ReadHardwareDeps> = {}) => {
  const probe = fakeHardwareProbe(facts);
  const clock = makeFixedClock(START);
  const errors: unknown[] = [];
  const reader = makeReadHardware({
    probe,
    clock,
    installed: () => Promise.resolve(null),
    gpuTotalMb: () => null,
    judge,
    onError: (error) => errors.push(error),
    ...more,
  });
  return { probe, clock, reader, errors };
};

describe('makeReadHardware', () => {
  it('reads the PC once on the first ask and answers every later one from that read', async () => {
    const { probe, reader } = setup(HARDWARE_CLASSES.nvidia24);

    const report = await reader.report();
    await reader.report();
    await reader.pick();
    await reader.summary();

    expect(HardwareReportSchema.parse(report)).toEqual(report);
    expect(report).toMatchObject({
      build: 'cu130',
      tier: 'good',
      budgetMb: 24_576,
      device: { vendor: 'nvidia', name: 'NVIDIA GeForce RTX 3090' },
      warnings: [],
      facts: HARDWARE_CLASSES.nvidia24,
    });
    expect(report.models.map((model) => model.fit)).toEqual(['full', 'full']);
    expect(probe.reads).toBe(1);
  });

  it('reads again on refresh, but not twice inside the window', async () => {
    const { probe, clock, reader } = setup(HARDWARE_CLASSES.nvidia24);
    await reader.report();

    await reader.report({ refresh: true });
    expect(probe.reads).toBe(1);

    clock.set(secondsLater(HARDWARE_REFRESH_WINDOW_MS / 1000 - 1));
    await reader.report({ refresh: true });
    expect(probe.reads).toBe(1);

    clock.set(secondsLater(HARDWARE_REFRESH_WINDOW_MS / 1000));
    await reader.report({ refresh: true });
    expect(probe.reads).toBe(2);
  });

  it('sees a card swapped in live: the next refresh outside the window changes the build, tier and budget', async () => {
    const { probe, clock, reader } = setup(HARDWARE_CLASSES.none);
    expect(await reader.report()).toMatchObject({ build: 'cpu', tier: 'none', budgetMb: null });

    probe.facts = HARDWARE_CLASSES.nvidia12;
    clock.set(secondsLater(60));
    expect(await reader.report({ refresh: true })).toMatchObject({
      build: 'cu130',
      tier: 'good',
      budgetMb: 12_282,
    });
    expect(reader.budgetMb()).toBe(12_282);
  });

  it('asks the PC afresh before an install (pick), and shares one read between asks made at once', async () => {
    const { probe, clock, reader } = setup(HARDWARE_CLASSES.nvidia24);
    await reader.report();
    probe.facts = HARDWARE_CLASSES.amd;
    clock.set(secondsLater(60));

    const [first, second] = await Promise.all([reader.pick(), reader.pick()]);

    expect(first.build).toBe('rocm');
    expect(second).toEqual(first);
    expect(probe.reads).toBe(2);
  });

  it('keeps the last good facts when a read fails, so one failed query never turns a known GPU into none', async () => {
    const { probe, clock, reader, errors } = setup(HARDWARE_CLASSES.nvidia24);
    await reader.report();

    probe.facts = null;
    clock.set(secondsLater(60));
    const kept = await reader.report({ refresh: true });
    expect(kept.facts).toEqual(HARDWARE_CLASSES.nvidia24);
    expect(kept.build).toBe('cu130');

    const throwing = { read: () => Promise.reject(new Error('powershell hung')) };
    const second = makeReadHardware({
      probe: throwing,
      clock,
      installed: () => Promise.resolve(null),
      gpuTotalMb: () => null,
      judge,
      onError: (error) => errors.push(error),
    });
    expect(await second.report()).toMatchObject({ facts: null, tier: 'unknown', build: 'cu130' });
    expect(errors).toHaveLength(1);
  });

  it('says nothing in the summary until a read has learned the facts, while the report still answers', async () => {
    const { reader } = setup(null);

    expect(await reader.summary()).toBeUndefined();
    expect(await reader.report()).toMatchObject({ facts: null, tier: 'unknown', budgetMb: null });
    expect(await reader.summary()).toBeUndefined();

    const read = setup(HARDWARE_CLASSES.amd);
    await read.reader.report();
    expect(await read.reader.summary()).toEqual({
      build: 'rocm',
      tier: 'good',
      budgetMb: 24_560,
      device: { vendor: 'amd', name: 'AMD Radeon RX 7900 XTX' },
      warnings: ['unverified'],
    });
  });

  it('keeps the card’s compute capability through a read that lost it, so what the card runs never flips', async () => {
    const card = (computeCap: number | null): HardwareFacts => ({
      ...HARDWARE_CLASSES.nvidia24,
      gpus: HARDWARE_CLASSES.nvidia24.gpus.map((gpu) => ({ ...gpu, computeCap })),
    });
    const { probe, clock, reader } = setup(card(8.6));
    expect(reader.computeCap()).toBeNull();
    await reader.report();
    expect(reader.computeCap()).toBe(8.6);

    probe.facts = card(null);
    clock.set(secondsLater(HARDWARE_REFRESH_WINDOW_MS / 1000));
    await reader.report({ refresh: true });

    expect(reader.computeCap()).toBe(8.6);
  });

  it('judges NVIDIA by nvidia-smi’s total once it has one, and by the engine’s own figure on AMD and Intel', async () => {
    let smi: number | null = null;
    const nvidia = setup(HARDWARE_CLASSES.nvidia24, { gpuTotalMb: () => smi });
    await nvidia.reader.report();
    expect(nvidia.reader.budgetMb()).toBe(24_576);
    smi = 24_564;
    expect(nvidia.reader.budgetMb()).toBe(24_564);

    const record: InstalledTorch = {
      build: 'rocm',
      device: { kind: 'hip', name: 'AMD Radeon RX 7900 XTX', totalMb: 24_000 },
    };
    const amd = setup(HARDWARE_CLASSES.amd, { installed: () => Promise.resolve(record) });
    expect(await amd.reader.report()).toMatchObject({ build: 'rocm', budgetMb: 24_000 });
    // the sync figure follows the engine record the last report read
    expect(amd.reader.budgetMb()).toBe(24_000);
  });

  it('reports the build the engine runs on, not the one a fresh read would pick, and none when its torch saw no device', async () => {
    const { reader } = setup(HARDWARE_CLASSES.nvidia24, {
      installed: () => Promise.resolve({ build: 'cu130', device: null }),
    });

    expect(await reader.report()).toMatchObject({ build: 'cu130', tier: 'none', budgetMb: null });
  });

  it('answers from what is known when the engine record cannot be read', async () => {
    const { reader, errors } = setup(HARDWARE_CLASSES.nvidia24, {
      installed: () => Promise.reject(new Error('install.json is broken')),
    });

    expect(await reader.report()).toMatchObject({ build: 'cu130', tier: 'good' });
    expect(errors).toHaveLength(1);
  });

  it('judges the models on the PC’s RAM as well as its budget', async () => {
    const seen: { gpuTotalMb: number | null; ramTotalMb: number | null }[] = [];
    const { reader } = setup(HARDWARE_CLASSES.nvidia8, {
      judge: (budget) => {
        seen.push(budget);
        return [];
      },
    });

    await reader.report();

    expect(seen.at(-1)).toEqual({ gpuTotalMb: 8_192, ramTotalMb: 65_536 });
  });

  it('judges the models again only when the PC, the engine record or the NVIDIA figure changed', async () => {
    let judged = 0;
    let record: InstalledTorch | null = null;
    let nvidiaMb: number | null = null;
    const { reader } = setup(HARDWARE_CLASSES.nvidia8, {
      installed: () => Promise.resolve(record === null ? null : { ...record }),
      gpuTotalMb: () => nvidiaMb,
      judge: (budget) => {
        judged += 1;
        return judge(budget);
      },
    });

    await reader.report();
    await reader.summary();
    await reader.report();
    expect(judged).toBe(1);

    record = { build: 'cu126', device: null };
    await reader.report();
    await reader.summary();
    expect(judged).toBe(2);

    nvidiaMb = 8_192;
    await reader.report();
    expect(judged).toBe(3);
  });

  it('judges the models again when what the judge reads besides the budget changed', async () => {
    let judged = 0;
    let key = 'a';
    const { reader } = setup(HARDWARE_CLASSES.nvidia8, {
      judgeKey: () => key,
      judge: (budget) => {
        judged += 1;
        return judge(budget);
      },
    });

    await reader.report();
    await reader.report();
    expect(judged).toBe(1);

    key = 'b';
    await reader.report();
    expect(judged).toBe(2);
  });
});
