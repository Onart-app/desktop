import { BLACKWELL_COMPUTE_CAP } from '@onart/contracts';

import type {
  FitTier,
  HardwareFacts,
  HardwareGpu,
  HardwareVendor,
  HardwareWarning,
  LocalTier,
  TorchBuild,
  TorchDevice,
} from '@onart/contracts';

// What runs locally on this PC: the torch build to install by the GPU's vendor, the memory the models are judged
// against, and the tier. Pure; nothing here refuses: a build, a warning or a tier stands in the refusal's place.

/** The oldest NVIDIA driver any torch build runs on. */
const DRIVER_FLOOR = 525;
/** The oldest NVIDIA driver that runs CUDA 13 (the `cu130` build). */
const DRIVER_CUDA_13 = 580;
/** The oldest compute capability `cu130` carries kernels for. */
const CAPABILITY_CUDA_13 = 7.5;
/** The oldest compute capability `cu126` carries kernels for. */
const CAPABILITY_FLOOR = 5;
/** The first Windows build that is Windows 11; ROCm for AMD runs there only. */
const WINDOWS_11_BUILD = 22_000;

/**
 * The AMD GPUs the ROCm build covers (RDNA 2 to 4): Radeon RX 6000, 7000 and 9000, Radeon PRO W6000 to W9000, and the
 * integrated 680M, 780M, 890M and 8060S. An older Radeon runs on the processor.
 */
const AMD_ROCM_NAMES: readonly RegExp[] = [
  /\bRX\s*[679]\d{3}/i,
  /\bPRO\s*W[6-9]\d{3}/i,
  /\b(?:680M|780M|890M|8060S)\b/i,
];

/** The Intel GPUs the XPU build covers: the Arc line. */
const INTEL_XPU_NAME = /\bArc\b/i;

/** The order an adapter wins in: the build it gets, a GPU build before the processor. */
const BUILD_RANK: Readonly<Record<TorchBuild, number>> = {
  cu130: 0,
  cu126: 1,
  rocm: 2,
  xpu: 3,
  cpu: 4,
};

const VENDOR_RANK: Readonly<Record<HardwareVendor, number>> = {
  nvidia: 0,
  amd: 1,
  intel: 2,
  other: 3,
};

/** The torch build chosen for a PC and the adapter it is chosen for. */
export interface TorchPick {
  readonly build: TorchBuild;
  /** The best adapter; null when there is none (or the facts are not read). */
  readonly gpu: HardwareGpu | null;
  readonly warnings: readonly HardwareWarning[];
}

/** The engine's own record of the torch it runs on. */
export interface InstalledTorch {
  readonly build: TorchBuild;
  /** What the install's check ran on; null when torch saw no device and the engine runs on the processor. */
  readonly device: TorchDevice | null;
}

type BuildPick = Pick<TorchPick, 'build' | 'warnings'>;

const cpuBuild = (...warnings: HardwareWarning[]): BuildPick => ({ build: 'cpu', warnings });
const gpuBuild = (build: TorchBuild, ...warnings: HardwareWarning[]): BuildPick => ({
  build,
  warnings,
});

/** The driver's major number from the maker's own form (`617.42`); null when it is unread or in another form. */
const driverMajor = (driver: string | null): number | null => {
  const match = driver === null ? null : /^(\d{3,4})\.\d+$/.exec(driver);
  return match === null ? null : Number(match[1]);
};

/**
 * The build for an NVIDIA adapter by its compute capability and driver. An unread capability or driver counts as new
 * enough, so a PC whose query failed keeps today's build.
 */
const nvidiaBuild = (gpu: HardwareGpu): BuildPick => {
  const driver = driverMajor(gpu.driver);
  const capability = gpu.computeCap;
  if (driver !== null && driver < DRIVER_FLOOR) {
    return cpuBuild('old-driver');
  }
  if (capability !== null && capability < CAPABILITY_FLOOR) {
    return cpuBuild();
  }
  const oldDriver = driver !== null && driver < DRIVER_CUDA_13;
  if (capability !== null && capability >= BLACKWELL_COMPUTE_CAP && oldDriver) {
    return cpuBuild('old-driver');
  }
  if (capability !== null && capability < CAPABILITY_CUDA_13) {
    return gpuBuild('cu126');
  }
  return oldDriver ? gpuBuild('cu126', 'old-driver') : gpuBuild('cu130');
};

const amdBuild = (gpu: HardwareGpu, os: HardwareFacts['os']): BuildPick => {
  if (!AMD_ROCM_NAMES.some((name) => name.test(gpu.name))) {
    return cpuBuild();
  }
  return os.build === null || os.build >= WINDOWS_11_BUILD
    ? gpuBuild('rocm', 'unverified')
    : cpuBuild('needs-windows-11');
};

const intelBuild = (gpu: HardwareGpu): BuildPick =>
  INTEL_XPU_NAME.test(gpu.name) ? gpuBuild('xpu', 'unverified') : cpuBuild();

/** The build one adapter alone would get. */
const buildOf = (gpu: HardwareGpu, os: HardwareFacts['os']): BuildPick => {
  switch (gpu.vendor) {
    case 'nvidia':
      return nvidiaBuild(gpu);
    case 'amd':
      return amdBuild(gpu, os);
    case 'intel':
      return intelBuild(gpu);
    case 'other':
      return cpuBuild();
  }
};

/**
 * The torch build to install and the adapter it is for. Each adapter gets the build it alone would get; the best wins by
 * the builds' order (`cu130`, `cu126`, `rocm`, `xpu`, then `cpu`), then by vendor, then by memory. NVIDIA `cu130` is
 * the build when the facts are not read, so a PC whose read failed installs as it always did. No adapter, or none a build
 * fits, gives `cpu`: the engine runs on the processor and only local diffusion falls away.
 */
export function pickTorchBuild(facts: HardwareFacts | null): TorchPick {
  if (facts === null) {
    return { build: 'cu130', gpu: null, warnings: [] };
  }
  const picks = facts.gpus
    .map((gpu) => ({ gpu, ...buildOf(gpu, facts.os) }))
    .toSorted(
      (a, b) =>
        BUILD_RANK[a.build] - BUILD_RANK[b.build] ||
        VENDOR_RANK[a.gpu.vendor] - VENDOR_RANK[b.gpu.vendor] ||
        (b.gpu.vramMb ?? 0) - (a.gpu.vramMb ?? 0),
    );
  return picks[0] ?? { build: 'cpu', gpu: null, warnings: [] };
}

/** What {@link localBudgetMb} judges. */
export interface BudgetInput {
  readonly pick: TorchPick;
  /** The engine's record of its torch; null while no engine is installed. */
  readonly installed: InstalledTorch | null;
  /** The diffusion card's last good total memory, in MiB, from nvidia-smi or the running engine; null until a reading has one. */
  readonly gpuTotalMb: number | null;
}

const NVIDIA_BUILDS: ReadonlySet<TorchBuild> = new Set(['cu130', 'cu126']);

/** The dedicated memory the registry gave; with `skipIntegrated`, none for an integrated adapter (its figure is a share of RAM). */
const registryBudgetMb = (gpu: HardwareGpu | null, skipIntegrated: boolean): number | null =>
  skipIntegrated && gpu?.integrated === true ? null : (gpu?.vramMb ?? null);

/**
 * The GPU memory local models are judged against, in MiB, or null when there is none to judge by: always the diffusion card's,
 * never a sum of cards. The card's last good reading comes first (nvidia-smi, or on AMD and Intel the running engine's own device
 * list). Without one, NVIDIA takes the figure the hardware read took from nvidia-smi; AMD and Intel the total the install's own
 * torch measured, else the registry's dedicated memory (not for an integrated adapter before an install: its figure is a share of
 * RAM). No budget for the `cpu` build or an install whose torch saw no device.
 */
export function localBudgetMb({ pick, installed, gpuTotalMb }: BudgetInput): number | null {
  const build = installed?.build ?? pick.build;
  if (build === 'cpu' || installed?.device === null) {
    return null;
  }
  if (NVIDIA_BUILDS.has(build)) {
    return gpuTotalMb ?? registryBudgetMb(pick.gpu, false);
  }
  return gpuTotalMb ?? installed?.device?.totalMb ?? registryBudgetMb(pick.gpu, installed === null);
}

/** What {@link localTier} judges. */
export interface TierInput {
  readonly facts: HardwareFacts | null;
  readonly build: TorchBuild;
  readonly installed: InstalledTorch | null;
  readonly budgetMb: number | null;
  /** How the best variant of each local diffusion model fits the budget. */
  readonly fits: readonly FitTier[];
}

/**
 * How well this PC runs diffusion models locally. `unknown` says nothing: the facts are not read, a GPU build's memory
 * is not, or there is no model to judge. `none`: the `cpu` build, an install whose torch saw no device, or no model fits even
 * with RAM's help. `good` when half or more of the models fit the GPU's memory, `small` otherwise.
 */
export function localTier({ facts, build, installed, budgetMb, fits }: TierInput): LocalTier {
  if (facts === null) {
    return 'unknown';
  }
  if (build === 'cpu' || (installed !== null && installed.device === null)) {
    return 'none';
  }
  if (budgetMb === null || fits.length === 0) {
    return 'unknown';
  }
  const full = fits.filter((fit) => fit === 'full').length;
  const usable = full + fits.filter((fit) => fit === 'partial').length;
  if (usable === 0) {
    return 'none';
  }
  return full * 2 >= fits.length ? 'good' : 'small';
}
