/** A job's working room in VRAM beyond its weights when its manifest declares none. */
export const WORK_MB = 1536;

/**
 * The working room a job needs: the allowance of the job's model (`catalog.memory.activationMb`) or, for a
 * post-processing job, of its helper's row (`activationMb`, InSPyReNet's 3072); else `WORK_MB`.
 */
export const workMbOf = (activationMb?: number): number => activationMb ?? WORK_MB;

/** True when the gate reads the GPU at all: only an engine that runs on the GPU (the stub and the CPU engines do not). */
export const needsGate = (usesGpu: boolean): boolean => usesGpu;
