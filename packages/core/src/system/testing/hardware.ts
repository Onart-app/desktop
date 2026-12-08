import { pickTorchBuild } from '../domain/local-diffusion.ts';

import type { HardwareFacts, HardwareGpu, TorchBuild, TorchDevice } from '@onart/contracts';
import type { HardwareProbe } from '../application/ports.ts';
import type { InstalledTorch } from '../domain/local-diffusion.ts';

// Fakes of hardware classes: each is a whole PC, so a test names the class instead of building facts by hand.

const MODERN_DRIVER = '617.42';

const nvidia = (
  name: string,
  vramMb: number,
  computeCap: number,
  driver = MODERN_DRIVER,
): HardwareGpu => ({
  vendor: 'nvidia',
  name,
  vramMb,
  integrated: false,
  driver,
  computeCap,
});

const amd = (name: string, vramMb: number): HardwareGpu => ({
  vendor: 'amd',
  name,
  vramMb,
  integrated: false,
  driver: '32.0.21025.1004',
  computeCap: null,
});

const intel = (name: string, vramMb: number, integrated = false): HardwareGpu => ({
  vendor: 'intel',
  name,
  vramMb,
  integrated,
  driver: '32.0.101.6078',
  computeCap: null,
});

/** A Windows 11 PC with 64 GB of RAM and room on the engine's drive, around `gpus`. */
const pc = (gpus: readonly HardwareGpu[], build = 26_300): HardwareFacts => ({
  gpus: [...gpus],
  ramMb: 65_536,
  os: { platform: 'win32', release: `10.0.${String(build)}`, build },
  engineDisk: { drive: 'E:', freeMb: 500_000 },
  modelsDisk: { drive: 'E:', freeMb: 500_000 },
});

/** The hardware classes the spec names, as whole PCs; the edges are the rows of the build table that sit on a line. */
export const HARDWARE_CLASSES = {
  /** RTX 3090, 24 GiB, a current driver: `cu130`, a good card. */
  nvidia24: pc([nvidia('NVIDIA GeForce RTX 3090', 24_576, 8.6)]),
  /** RTX 4070 SUPER: 12282 MiB, so a fixed 12 GB line would call it small. */
  nvidia12: pc([nvidia('NVIDIA GeForce RTX 4070 SUPER', 12_282, 8.9)]),
  nvidia8: pc([nvidia('NVIDIA GeForce RTX 3060 Ti', 8_192, 8.6)]),
  /** GTX 1650: compute capability 7.5, the oldest `cu130` carries. */
  nvidia4: pc([nvidia('NVIDIA GeForce GTX 1650', 4_096, 7.5)]),
  /** RX 7900 XTX on Windows 11: `rocm`, unverified. */
  amd: pc([amd('AMD Radeon RX 7900 XTX', 24_560)]),
  /** Arc A770 16 GB: `xpu`, unverified. */
  intel: pc([intel('Intel(R) Arc(TM) A770 Graphics', 16_384)]),
  /** An RTX 3090 and an RTX 3080 Ti: both are listed, the engine draws on the first, the budget is its memory. */
  twoCards: pc([
    nvidia('NVIDIA GeForce RTX 3090', 24_576, 8.6),
    nvidia('NVIDIA GeForce RTX 3080 Ti', 12_288, 8.6),
  ]),
  /** No adapter that draws: the processor runs the engine. */
  none: pc([]),
  /** GTX 1080 Ti, compute capability 6.1: `cu126`, the card is why. */
  nvidiaPascal: pc([nvidia('NVIDIA GeForce GTX 1080 Ti', 11_264, 6.1)]),
  /** An RTX 3090 on driver 552.22: `cu126`, the driver is why. */
  nvidiaOldDriver: pc([nvidia('NVIDIA GeForce RTX 3090', 24_576, 8.6, '552.22')]),
  /** RX 580, before RDNA 2: the processor. */
  amdOld: pc([amd('AMD Radeon RX 580 Series', 8_192)]),
  /** An integrated Intel UHD and an RTX 4060 Laptop: the NVIDIA one wins. */
  laptop: pc([
    intel('Intel(R) UHD Graphics', 1_024, true),
    nvidia('NVIDIA GeForce RTX 4060 Laptop GPU', 8_188, 8.9),
  ]),
} as const satisfies Record<string, HardwareFacts>;

/** One hardware class. */
export type HardwareClass = keyof typeof HARDWARE_CLASSES;

/** The same PC on an older Windows, for the rows that depend on the build. */
export const onWindows10 = (facts: HardwareFacts): HardwareFacts => ({
  ...facts,
  os: { platform: 'win32', release: '10.0.19045', build: 19_045 },
});

/** A `HardwareProbe` fake: `facts` is what `read` answers (null = the read failed); `reads` counts. */
export const fakeHardwareProbe = (
  facts: HardwareFacts | null,
): HardwareProbe & { facts: HardwareFacts | null; reads: number } => {
  const probe = {
    facts,
    reads: 0,
    read: () => {
      probe.reads += 1;
      return Promise.resolve(probe.facts);
    },
  };
  return probe;
};

/** The kind of device each build's torch check looks for; none on the processor build. */
const DEVICE_KIND: Readonly<Record<TorchBuild, TorchDevice['kind'] | null>> = {
  cu130: 'cuda',
  cu126: 'cuda',
  rocm: 'hip',
  xpu: 'xpu',
  cpu: null,
};

/**
 * What a finished install on this PC leaves in the engine's record: the build the PC gets, and the device its torch check finds
 * (the best adapter, with the memory the registry gave; none on the processor build).
 */
export const installedTorchOn = (facts: HardwareFacts): InstalledTorch => {
  const { build, gpu } = pickTorchBuild(facts);
  const kind = DEVICE_KIND[build];
  return {
    build,
    device: kind === null || gpu === null ? null : { kind, name: gpu.name, totalMb: gpu.vramMb },
  };
};
