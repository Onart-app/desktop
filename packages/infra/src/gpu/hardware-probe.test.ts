import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { makeHardwareProbe, mergeAdapters } from './hardware-probe.ts';
import { parseWindowsAdapters } from './windows-hardware.ts';

import type { HardwareProbeOptions } from './hardware-probe.ts';
import type { NvidiaCard } from './nvidia-smi.ts';
import type { HardwareGpu } from '@onart/contracts';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const rtx3090: NvidiaCard = {
  name: 'NVIDIA GeForce RTX 3090',
  totalMb: 24_576,
  driver: '617.42',
  computeCap: 8.6,
};

const cimNvidia = (name: string, vramMb: number | null): HardwareGpu => ({
  vendor: 'nvidia',
  name,
  vramMb,
  integrated: false,
  driver: '31.0.15.1234',
  computeCap: null,
});

describe('mergeAdapters', () => {
  it('puts nvidia-smi’s memory, driver and capability on the adapter CIM listed (the registry figure is capped at 4 GiB)', () => {
    expect(mergeAdapters([cimNvidia('NVIDIA GeForce RTX 3090', 4095)], [rtx3090])).toEqual([
      {
        vendor: 'nvidia',
        name: 'NVIDIA GeForce RTX 3090',
        vramMb: 24_576,
        integrated: false,
        driver: '617.42',
        computeCap: 8.6,
      },
    ]);
  });

  it('keeps the adapters of other vendors in place and meets each card once, by name first', () => {
    const windows = parseWindowsAdapters(fixture('windows-adapters.synthesized-laptop.json'));
    const merged = mergeAdapters(windows, [
      {
        name: 'NVIDIA GeForce RTX 4060 Laptop GPU',
        totalMb: 8188,
        driver: '560.94',
        computeCap: 8.9,
      },
    ]);

    expect(merged?.map((gpu) => [gpu.vendor, gpu.vramMb, gpu.computeCap])).toEqual([
      ['intel', 1024, null],
      ['nvidia', 8188, 8.9],
    ]);
  });

  it('adds a card CIM did not list, and lists two identical cards twice', () => {
    expect(mergeAdapters([], [rtx3090, rtx3090])).toHaveLength(2);
    expect(mergeAdapters([cimNvidia('NVIDIA RTX 3090', null)], [rtx3090, rtx3090])).toHaveLength(2);
  });

  it('builds the NVIDIA adapters from the cards when PowerShell failed, and is null when no source read', () => {
    expect(mergeAdapters(null, [rtx3090])).toMatchObject([{ vendor: 'nvidia', vramMb: 24_576 }]);
    expect(mergeAdapters(null, [])).toBeNull();
    expect(mergeAdapters([], [])).toEqual([]);
  });
});

describe('makeHardwareProbe', () => {
  const memory = { read: () => ({ totalMb: 65_536, freeMb: 30_000 }) };
  const disks = {
    usage: () =>
      Promise.resolve({ totalBytes: 2_000_000 * 1024 * 1024, freeBytes: 500_000 * 1024 * 1024 }),
  };
  const options = (more: Partial<HardwareProbeOptions> = {}): HardwareProbeOptions => ({
    engineHome: () => 'E:\\Studio\\engines\\comfy',
    memory,
    disks,
    platform: 'win32',
    release: '10.0.26300',
    runPowerShell: () => Promise.resolve(fixture('windows-adapters.json')),
    runNvidiaSmi: () => Promise.resolve(fixture('query-cards.txt')),
    ...more,
  });

  it('reads this PC: the adapters merged with nvidia-smi, the OS build, the RAM and the engine drive’s free space', async () => {
    const facts = await makeHardwareProbe(options()).read();

    expect(facts).toMatchObject({
      ramMb: 65_536,
      os: { platform: 'win32', release: '10.0.26300', build: 26_300 },
      engineDisk: { drive: 'E:', freeMb: 500_000 },
    });
    expect(facts?.gpus.map((gpu) => [gpu.vendor, gpu.vramMb, gpu.computeCap])).toEqual([
      ['nvidia', 24_576, 8.6],
      ['other', null, null],
    ]);
  });

  it('still answers with the cards alone when PowerShell fails, and says which source failed', async () => {
    const failed: string[] = [];
    const facts = await makeHardwareProbe(
      options({
        runPowerShell: () => Promise.reject(new Error('timed out')),
        onError: (source) => failed.push(source),
      }),
    ).read();

    expect(facts?.gpus).toMatchObject([{ vendor: 'nvidia', vramMb: 24_576 }]);
    expect(failed).toEqual(['adapters']);
  });

  it('answers null (a failed read, not a PC without a GPU) when neither source listed the adapters', async () => {
    const probe = makeHardwareProbe(
      options({
        runPowerShell: () => Promise.reject(new Error('timed out')),
        runNvidiaSmi: () => Promise.reject(new Error('spawn nvidia-smi ENOENT')),
      }),
    );

    await expect(probe.read()).resolves.toBeNull();
  });

  it('reads the free space of the models folder’s drive beside the engine’s, and leaves it null when no folder is given', async () => {
    const usage = (path: string) =>
      Promise.resolve({
        totalBytes: 2_000_000 * 1024 * 1024,
        freeBytes: (path.startsWith('F:') ? 120_000 : 500_000) * 1024 * 1024,
      });
    const facts = await makeHardwareProbe(
      options({ modelsHome: () => 'F:\\Models', disks: { usage } }),
    ).read();
    expect(facts).toMatchObject({
      engineDisk: { drive: 'E:', freeMb: 500_000 },
      modelsDisk: { drive: 'F:', freeMb: 120_000 },
    });
    expect((await makeHardwareProbe(options()).read())?.modelsDisk).toBeNull();
  });

  it('reads a PC with no card that draws as an empty list, and leaves the disk null when the drive cannot be read', async () => {
    const failed: string[] = [];
    const facts = await makeHardwareProbe(
      options({
        runPowerShell: () => Promise.resolve(fixture('windows-adapters.synthesized-basic.json')),
        runNvidiaSmi: () => Promise.resolve(''),
        disks: { usage: () => Promise.reject(new Error('no such drive')) },
        onError: (source) => failed.push(source),
      }),
    ).read();

    expect(facts).toMatchObject({ gpus: [], engineDisk: null });
    expect(failed).toEqual(['disk']);
  });

  it('lists no adapters off Windows and does not run the Windows tools', async () => {
    const facts = await makeHardwareProbe(
      options({
        platform: 'linux',
        release: '6.8.0',
        runPowerShell: () => Promise.reject(new Error('must not run')),
        runNvidiaSmi: () => Promise.reject(new Error('must not run')),
      }),
    ).read();

    expect(facts).toMatchObject({ gpus: [], os: { platform: 'linux', build: null } });
  });
});
