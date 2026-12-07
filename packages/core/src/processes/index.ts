// The processes module: what belongs to no single process — their facts, the machine's process table, and the lifecycle pieces
// every supervisor of a child process shares (the lane, the quiet act, the verified kill, the reap of a record).
export {
  endByFacts,
  endsWithin,
  exitWithin,
  killRun,
  makeSerialLane,
  quietly,
  reapRecordedProcess,
  unattached,
} from './application/process-lifecycle.ts';
export type { Killable, SerialLane } from './application/process-lifecycle.ts';
export type { PortOwner, PortProbe, ProcessInfo, Sleep } from './application/ports.ts';
export { commandLineArgs, isInsideFolder } from './domain/process-facts.ts';
export type { ProcessFacts } from './domain/process-facts.ts';
