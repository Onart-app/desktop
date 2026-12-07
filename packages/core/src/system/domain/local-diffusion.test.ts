import { describe, expect, it } from 'vitest';

import { HARDWARE_CLASSES, installedTorchOn, onWindows10 } from '../testing/index.ts';
import { localBudgetMb, localTier, pickTorchBuild } from './local-diffusion.ts';

import type { HardwareFacts, HardwareGpu } from '@onart/contracts';

/** `facts` with its adapters changed one by one. */
const withGpus = (
  facts: HardwareFacts,
  change: (gpu: HardwareGpu) => Partial<HardwareGpu>,
): HardwareFacts => ({ ...facts, gpus: facts.gpus.map((gpu) => ({ ...gpu, ...change(gpu) })) });

const rtx3090 = HARDWARE_CLASSES.nvidia24;

describe('pickTorchBuild', () => {
  it.each([
    ['nvidia24', 'cu130', []],
    ['nvidiaPascal', 'cu126', []],
    ['nvidiaOldDriver', 'cu126', ['old-driver']],
    ['amd', 'rocm', ['unverified']],
    ['intel', 'xpu', ['unverified']],
    ['amdOld', 'cpu', []],
    ['none', 'cpu', []],
  ] as const)('gives %s the %s build with warnings %j', (name, build, warnings) => {
    expect(pickTorchBuild(HARDWARE_CLASSES[name])).toMatchObject({ build, warnings });
  });

  it('keeps the NVIDIA path when the facts are not read, so a failed read installs as it always did', () => {
    expect(pickTorchBuild(null)).toEqual({ build: 'cu130', gpu: null, warnings: [] });
  });

  it('puts an NVIDIA card on the CPU build only when no CUDA build runs it, saying so when the driver is why', () => {
    const on = (computeCap: number | null, driver: string | null) =>
      pickTorchBuild(withGpus(rtx3090, () => ({ computeCap, driver })));

    expect(on(4.9, '617.42')).toMatchObject({ build: 'cpu', warnings: [] });
    expect(on(8.6, '510.60')).toMatchObject({ build: 'cpu', warnings: ['old-driver'] });
    // Blackwell's kernels came with CUDA 12.8: cu126 cannot run it, so an old driver leaves the CPU
    expect(on(12, '552.22')).toMatchObject({ build: 'cpu', warnings: ['old-driver'] });
    expect(on(12, '580.10')).toMatchObject({ build: 'cu130', warnings: [] });
    // the edges of the rows: driver 580 and capability 7.5 belong to cu130, 579 and 7.4 do not
    expect(on(8.6, '580.00')).toMatchObject({ build: 'cu130' });
    expect(on(8.6, '579.99')).toMatchObject({ build: 'cu126', warnings: ['old-driver'] });
    expect(on(7.4, '617.42')).toMatchObject({ build: 'cu126', warnings: [] });
    expect(on(5, '617.42')).toMatchObject({ build: 'cu126' });
    // what the query could not read counts as new enough
    expect(on(null, null)).toMatchObject({ build: 'cu130', warnings: [] });
  });

  it('judges an AMD card by its name, never by the vendor alone', () => {
    const named = (name: string) =>
      pickTorchBuild(withGpus(HARDWARE_CLASSES.amd, () => ({ name })));

    for (const supported of [
      'AMD Radeon RX 6600 XT',
      'AMD Radeon RX 9070 XT',
      'AMD Radeon PRO W7900',
      'AMD Radeon 780M Graphics',
      'AMD Radeon(TM) 8060S Graphics',
    ]) {
      expect(named(supported).build, supported).toBe('rocm');
    }
    for (const older of [
      'AMD Radeon RX 5700 XT',
      'AMD Radeon RX 580 Series',
      'AMD Radeon Vega 8',
    ]) {
      expect(named(older).build, older).toBe('cpu');
    }
  });

  it('runs ROCm on Windows 11 only: Windows 10 gets the CPU build and the reason', () => {
    expect(pickTorchBuild(onWindows10(HARDWARE_CLASSES.amd))).toMatchObject({
      build: 'cpu',
      warnings: ['needs-windows-11'],
    });
    const unknownBuild = {
      ...HARDWARE_CLASSES.amd,
      os: { ...HARDWARE_CLASSES.amd.os, build: null },
    };
    expect(pickTorchBuild(unknownBuild).build).toBe('rocm');
    expect(pickTorchBuild(onWindows10(HARDWARE_CLASSES.nvidia24)).build).toBe('cu130');
  });

  it('gives only Intel Arc the XPU build', () => {
    const uhd = withGpus(HARDWARE_CLASSES.intel, () => ({ name: 'Intel(R) UHD Graphics' }));
    expect(pickTorchBuild(uhd)).toMatchObject({ build: 'cpu', warnings: [] });
  });

  it('picks the best adapter: the build first, then the vendor, then the memory', () => {
    const [intelCard] = HARDWARE_CLASSES.intel.gpus;
    const [amdCard] = HARDWARE_CLASSES.amd.gpus;
    const [pascal] = HARDWARE_CLASSES.nvidiaPascal.gpus;
    const [big, small] = [rtx3090.gpus[0], HARDWARE_CLASSES.nvidia12.gpus[0]];
    const pc = (...gpus: (HardwareGpu | undefined)[]): HardwareFacts => ({
      ...rtx3090,
      gpus: gpus.filter((gpu) => gpu !== undefined),
    });

    // the laptop's integrated adapter never takes the discrete one's place
    expect(pickTorchBuild(HARDWARE_CLASSES.laptop).gpu?.vendor).toBe('nvidia');
    // cu126 on the NVIDIA card outranks rocm and xpu
    expect(pickTorchBuild(pc(amdCard, intelCard, pascal)).build).toBe('cu126');
    expect(pickTorchBuild(pc(intelCard, amdCard)).build).toBe('rocm');
    // the same build: the card with more memory
    expect(pickTorchBuild(pc(small, big)).gpu?.vramMb).toBe(24_576);
  });
});

describe('localBudgetMb', () => {
  const budget = (
    facts: HardwareFacts | null,
    installed: ReturnType<typeof installedTorchOn> | null = null,
    gpuTotalMb: number | null = null,
  ) => localBudgetMb({ pick: pickTorchBuild(facts), installed, gpuTotalMb });

  it('judges NVIDIA by nvidia-smi’s last good total, else the figure the hardware read took from it', () => {
    expect(budget(rtx3090, null, 24_000)).toBe(24_000);
    expect(budget(rtx3090)).toBe(24_576);
    expect(budget(HARDWARE_CLASSES.nvidia12, installedTorchOn(HARDWARE_CLASSES.nvidia12))).toBe(
      12_282,
    );
    expect(budget(withGpus(rtx3090, () => ({ vramMb: null })))).toBeNull();
  });

  it('judges AMD and Intel by the registry’s dedicated memory until the install measures its own total', () => {
    expect(budget(HARDWARE_CLASSES.amd)).toBe(24_560);
    expect(budget(HARDWARE_CLASSES.intel)).toBe(16_384);
    expect(
      budget(HARDWARE_CLASSES.amd, {
        build: 'rocm',
        device: { kind: 'hip', name: 'AMD Radeon RX 7900 XTX', totalMb: 24_000 },
      }),
    ).toBe(24_000);
  });

  it('judges AMD by the running engine’s total for its device once it has read one, and a two-card PC by card 0 alone', () => {
    const installed = installedTorchOn(HARDWARE_CLASSES.amd);
    expect(budget(HARDWARE_CLASSES.amd, installed, 24_464)).toBe(24_464);
    // 3090 + 3080 Ti: the card the engine draws on, never the 36 GB the two make
    expect(budget(HARDWARE_CLASSES.twoCards)).toBe(24_576);
  });

  it('gives an integrated adapter no budget before an install: its figure is a share of RAM', () => {
    const integrated = withGpus(HARDWARE_CLASSES.amd, () => ({ integrated: true, vramMb: 512 }));
    expect(budget(integrated)).toBeNull();
    expect(
      budget(integrated, {
        build: 'rocm',
        device: { kind: 'hip', name: 'AMD Radeon 780M Graphics', totalMb: 8192 },
      }),
    ).toBe(8192);
  });

  it('gives the CPU build, an install whose torch saw no device and a PC with no adapter no budget', () => {
    expect(budget(HARDWARE_CLASSES.none)).toBeNull();
    expect(budget(HARDWARE_CLASSES.amdOld)).toBeNull();
    expect(budget(rtx3090, { build: 'cu130', device: null }, 24_576)).toBeNull();
    expect(budget(rtx3090, { build: 'cpu', device: null }, 24_576)).toBeNull();
  });
});

describe('localTier', () => {
  const tier = (
    fits: Parameters<typeof localTier>[0]['fits'],
    more: Partial<Parameters<typeof localTier>[0]> = {},
  ) =>
    localTier({
      facts: rtx3090,
      build: 'cu130',
      installed: null,
      budgetMb: 24_576,
      fits,
      ...more,
    });

  it('says good when half or more of the models fit the GPU, small when fewer do', () => {
    expect(tier(['full', 'full', 'none'])).toBe('good');
    expect(tier(['full', 'partial'])).toBe('good');
    expect(tier(['full', 'partial', 'partial'])).toBe('small');
    expect(tier(['partial', 'partial'])).toBe('small');
  });

  it('says none when no model fits even with RAM’s help, and for the CPU build or an install with no device', () => {
    expect(tier(['none', 'none'])).toBe('none');
    expect(tier(['full'], { build: 'cpu' })).toBe('none');
    expect(tier(['full'], { installed: { build: 'cu130', device: null } })).toBe('none');
    expect(tier([], { facts: HARDWARE_CLASSES.none, build: 'cpu', budgetMb: null })).toBe('none');
  });

  it('says nothing (unknown) when the facts are not read, the budget is not, or there is no model to judge', () => {
    expect(tier(['full'], { facts: null })).toBe('unknown');
    expect(tier(['unknown'], { budgetMb: null })).toBe('unknown');
    expect(tier([])).toBe('unknown');
  });
});
