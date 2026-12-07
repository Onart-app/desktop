// The memory module: the studio's model memory under the user's hand.
// The room judgement (`decideRoom`), the causes of every change, and the service that holds the chosen and held parts,
// runs the acts on a lane and keeps the transitions ring. `core/memory` never imports `core/queue`.
export { makeMemoryService } from './application/memory-service.ts';
export type { ChosenPart, MemoryService } from './application/memory-service.ts';
export type {
  EnginePart,
  LlmResidency,
  MemoryConfig,
  MemoryEngine,
  OwnRoot,
  PartDemand,
  ProcessMemory,
  ProcessReading,
  ProcessSample,
  TurnAct,
} from './application/ports.ts';
export { HOLD_UNCONFIRMED_MS } from './application/lane-bounds.ts';
export { actCause } from './domain/causes.ts';
export { decideRoom, frameFixedRefusal, shouldParkHelper } from './domain/room.ts';
export type { RoomSnapshot } from './domain/room.ts';
export { isUnknownPartError, unknownPartError } from './domain/unknown-part.ts';
