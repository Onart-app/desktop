import { afterEach, describe, expect, it } from 'vitest';

import { makeEngineDevices } from '../engine/engine-devices.ts';
import { loadFixture } from '../comfy/testing/engine-harness.ts';
import { startFakeComfy } from '../comfy/testing/fake-comfy-server.ts';

import { makeEngineDevicesProbe, makeGpuProbe } from './engine-devices-probe.ts';

import type { FakeDevice } from '../comfy/testing/fake-comfy-devices.ts';
import type { FakeComfy } from '../comfy/testing/fake-comfy-server.ts';
import type { GpuProbe } from '@onart/core';

let fake: FakeComfy | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

const AMD_DEVICES = [
  {
    name: 'AMD Radeon RX 7900 XTX',
    type: 'cuda',
    index: 0,
    vramTotalMb: 24_560,
    vramFreeMb: 20_000,
  },
  { name: 'cpu', type: 'cpu', index: 0, vramTotalMb: 65_536, vramFreeMb: 40_000 },
] as const;

const startEngine = async (devices: readonly FakeDevice[]) => {
  fake = await startFakeComfy(await loadFixture('interrupt'), { devices });
  return fake;
};

const systemStatsAsked = (engine: FakeComfy): number =>
  engine.requests.filter((request) => request.path === '/system_stats').length;

describe('the GPU read from the engine’s devices', () => {
  it('on a PC with no nvidia-smi the budget card is the engine’s primary device, its memory read in MiB, and the processor is no card', async () => {
    const engine = await startEngine(AMD_DEVICES);
    const probe = makeGpuProbe(
      { read: () => Promise.resolve(null) },
      makeEngineDevicesProbe({ devices: makeEngineDevices(), port: () => engine.port }),
    );

    expect(await probe.read()).toEqual({
      name: 'AMD Radeon RX 7900 XTX',
      totalMb: 24_560,
      freeMb: 20_000,
      foreign: [],
      cards: [{ index: 0, name: 'AMD Radeon RX 7900 XTX', totalMb: 24_560, freeMb: 20_000 }],
    });
  });

  it('never asks the engine while nvidia-smi answers', async () => {
    const engine = await startEngine(AMD_DEVICES);
    const smi: GpuProbe = {
      read: () => Promise.resolve({ name: 'NVIDIA', totalMb: 12_288, freeMb: 9000, foreign: [] }),
    };
    const probe = makeGpuProbe(
      smi,
      makeEngineDevicesProbe({ devices: makeEngineDevices(), port: () => engine.port }),
    );

    expect((await probe.read())?.totalMb).toBe(12_288);
    expect(systemStatsAsked(engine)).toBe(0);
  });

  it('reads nothing while the engine does not run, and when it lists only the processor', async () => {
    const engine = await startEngine([AMD_DEVICES[1]]);
    const stopped = makeEngineDevicesProbe({ devices: makeEngineDevices(), port: () => undefined });
    const cpuOnly = makeEngineDevicesProbe({
      devices: makeEngineDevices(),
      port: () => engine.port,
    });

    expect(await stopped.read()).toBeNull();
    expect(systemStatsAsked(engine)).toBe(0);
    expect(await cpuOnly.read()).toBeNull();
  });
});
