// The engines module: the supervisor's lifecycle and the Engine port.
export { assertEngineInUse, makeEngineRegistry } from './application/engine-registry.ts';
export { reapOwnEngine } from './application/engine-processes.ts';
export { ENGINE_PORT_SPAN } from './domain/engine-lifecycle.ts';
export { ENGINE_START_LIMIT_MS, makeEngineSupervisor } from './application/engine-supervisor.ts';
export type { EngineSupervisor, EngineSupervisorDeps } from './application/engine-supervisor.ts';
export type {
  Engine,
  EngineDevice,
  EngineDevices,
  EngineEntry,
  EngineLaunch,
  EngineLatent,
  EngineOutputFile,
  EnginePreview,
  EngineProbe,
  EngineProcess,
  EngineProgress,
  EngineRecord,
  EngineRecordStore,
  EngineRegistry,
  EngineResult,
  EngineTrace,
  EngineStartResult,
} from './application/ports.ts';
export type { EngineIdentity } from './domain/engine-identity.ts';
