import type { GpuProbe } from '@onart/core';

/** A GPU probe that finds no GPU: tests never run the real nvidia-smi. */
export const noGpu: GpuProbe = { read: () => Promise.resolve(null) };
