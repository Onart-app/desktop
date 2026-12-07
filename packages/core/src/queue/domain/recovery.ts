import type { ErrorPayload } from '@onart/contracts';

/** A job is tried at most this often: the first run plus one retry. */
const MAX_ATTEMPTS = 2;

/**
 * What to do with a failed job:
 * - `offload`: out of memory: every engine part moves VRAM → RAM (still held), then the job is retried once;
 * - `exit`: a sticky CUDA error, or the engine dropped under a running job (a crash): the engine process is gone with its
 *   parts, the job waits (no reload, no retry);
 * - `wait`: `not-loaded`, a part was not in memory when ComfyUI reached it: the job waits in `waiting_model`;
 * - `fail`: anything else, or an out-of-memory second time.
 */
export type Recovery = 'offload' | 'exit' | 'wait' | 'fail';

/** What the decision looks at. */
export interface RecoveryInput {
  /** The job's error as the API shows it (`ENGINE_FAILED` carries `details.kind`). */
  readonly error: ErrorPayload;
  /** Attempts so far, the failed one included. */
  readonly attempts: number;
  /** The job had reached `running` when it failed: the engine had taken its prompt. Absent: false. */
  readonly ran?: boolean;
}

/**
 * The retry policy, keyed off `details.kind` that ComfyEngine sets, never off message text. An out-of-memory error with an
 * attempt left offloads and retries; a CUDA error exits the engine and waits, and so does a dropped engine under a running
 * job (`ENGINE_UNAVAILABLE`: its frame is lost either way, the jobs behind wait for a load); a part missing at the
 * graph waits; the rest fails the job. An engine that cannot start (the job was not yet `running`) fails it, and so does one
 * that only went silent (`details.kind` `silent`, the watchdog): nothing says it died, so it is not stopped for that.
 */
export const decideRecovery = ({ error, attempts, ran = false }: RecoveryInput): Recovery => {
  if (error.code === 'ENGINE_UNAVAILABLE') {
    return ran && error.details?.kind !== 'silent' ? 'exit' : 'fail';
  }
  if (error.code !== 'ENGINE_FAILED') {
    return 'fail';
  }
  const kind = error.details?.kind;
  if (kind === 'not-loaded') {
    return 'wait';
  }
  if (kind === 'cuda') {
    return 'exit';
  }
  return kind === 'oom' && attempts < MAX_ATTEMPTS ? 'offload' : 'fail';
};

/** Why the engine is told to have stopped, for an `exit` of `error`: the alert names it («Рушій зупинився після помилки CUDA»). */
export const exitCause = (error: ErrorPayload): 'cuda' | 'crash' =>
  error.code === 'ENGINE_FAILED' ? 'cuda' : 'crash';
