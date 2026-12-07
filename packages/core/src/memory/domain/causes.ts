import type { MemoryCause, MemoryCauseKind } from '@onart/contracts';

/** VRAM an idle part must lose, in MiB, before the drop counts as other programs pushing it out. */
const PRESSURE_DROP_MB = 512;

/**
 * The cause of one of the studio's own acts, written before the act runs: its kind, who (an agent's name, or
 * `job` / `llm` for an automatic load) and when. `by` is left out when none is given.
 */
export const actCause = (kind: MemoryCauseKind, at: string, by?: string): MemoryCause =>
  by === undefined ? { kind, at } : { kind, by, at };

/** What the reading shows about one change the studio did not start. */
export interface ObservedChange {
  /** The act of ours in flight for this part, if any: it names the change. */
  readonly act: MemoryCause | undefined;
  /** How much VRAM the part lost since the last reading, in MiB (negative when it gained). */
  readonly vramDropMb: number;
  /** How much other programs' VRAM grew since the last reading, in MiB (negative when it shrank). */
  readonly othersGrowthMb: number;
  /** When the change was seen, UTC ISO-8601. */
  readonly at: string;
}

/**
 * The cause of a change seen in a reading (pure). An act of ours names itself. Without one, a part of ours that lost
 * ≥ `PRESSURE_DROP_MB` while other programs grew was pushed out by them (`pressure`); every other change the studio did
 * not make is the engine's own (`job`: a re-read or a streamed move).
 */
export const attributeCause = (change: ObservedChange): MemoryCause => {
  if (change.act !== undefined) {
    return change.act;
  }
  if (change.vramDropMb >= PRESSURE_DROP_MB && change.othersGrowthMb > 0) {
    return { kind: 'pressure', at: change.at };
  }
  return { kind: 'job', at: change.at };
};
