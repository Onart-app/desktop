// The system module: the clock port, the status use case, the GPU, disk and timer ports.
export { makeGetSystemStatus } from './application/get-system-status.ts';
export type { GetSystemStatus } from './application/get-system-status.ts';
export type {
  Clock,
  CpuProbe,
  DiskProbe,
  GpuProbe,
  HardwareProbe,
  IdGen,
  IdKind,
  IdOf,
  MemoryProbe,
  StatusSources,
  Timers,
} from './application/ports.ts';
export { makeReadDisks } from './application/read-disks.ts';
export { isForgotten, makeBackgroundHasher } from './application/background-hasher.ts';
export { untilAborted } from './application/until-aborted.ts';
export { conflictRefusal } from './application/conflict-refusal.ts';
export { makeOpenKnownFolder } from './application/open-known-folder.ts';
export { failureText, newRunSlot } from './application/run-slot.ts';
export type { RunSlot } from './application/run-slot.ts';
export { placeBlock } from './domain/placement.ts';
export type { Placed } from './domain/placement.ts';
export { makeReadHardware } from './application/read-hardware.ts';
export type { ReadHardware } from './application/read-hardware.ts';
