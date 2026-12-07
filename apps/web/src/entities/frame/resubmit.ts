import type { StudioClient } from '../../shared/api/index.ts';
import type { GenerationRequest, PostProcessRequest, SubmitResult, TurnId } from '@onart/contracts';

/** The request that puts a cancelled turn's work back: which procedure to call and with what. */
export type Resubmit =
  | { kind: 'generate'; request: GenerationRequest }
  | { kind: 'postprocess'; request: PostProcessRequest };

/** A turn as {@link resubmitOf} reads it: a stored `Turn` of the thread, or the act's own record of what it submitted. */
export type ResubmitTurn = Resubmit | { kind: 'note' | 'import' };

/**
 * The request that makes the cancelled jobs again (the redo of a submit): a generation turn is sent again with `seeds` replaced
 * by the cancelled jobs' own, so the frames that already exist are not asked for twice; a post-processing turn is sent as it was.
 * Both start a new turn in the same thread. Null for a note, or when no seed is left to ask for.
 */
export function resubmitOf(turn: ResubmitTurn, seeds: readonly number[]): Resubmit | null {
  if (turn.kind === 'postprocess') {
    return { kind: 'postprocess', request: { ...turn.request } };
  }
  const [first, ...rest] = seeds;
  if (turn.kind !== 'generate' || first === undefined) {
    return null;
  }
  return { kind: 'generate', request: { ...turn.request, seeds: [first, ...rest] } };
}

/**
 * Sends a {@link Resubmit} through the procedure its kind names (`generate.submit` / `postprocess.run`): one path for the redo of
 * a submit and the post-processing runs a queue undo sends. `onSent` hears the answer (a model not in memory is offered there).
 */
export async function sendResubmit(
  client: StudioClient,
  resubmit: Resubmit,
  onSent?: (result: SubmitResult) => void,
): Promise<SubmitResult> {
  const result = await (resubmit.kind === 'generate'
    ? client.generate.submit(resubmit.request)
    : client.postprocess.run(resubmit.request));
  onSent?.(result);
  return result;
}

/**
 * The work an undo of a cancel or of «Очистити чергу» puts back into the queue: the cancelled seeds of a generation go back into
 * their own request (`generate.more`: its row, group and count), a post-processing run is sent again as it was.
 */
export type Restore =
  { kind: 'more'; turnId: TurnId; seeds: number[] } | Extract<Resubmit, { kind: 'postprocess' }>;

/** What puts a cancelled turn's work back; null for a note, or when no seed is left to put back. */
export function restoreOf(
  turn: ResubmitTurn,
  turnId: TurnId,
  seeds: readonly number[],
): Restore | null {
  if (turn.kind === 'postprocess') {
    return { kind: 'postprocess', request: { ...turn.request } };
  }
  return turn.kind === 'generate' && seeds.length > 0
    ? { kind: 'more', turnId, seeds: [...seeds] }
    : null;
}

/** Sends a {@link Restore} through `generate.more` or `postprocess.run`; `onSent` hears the answer. */
export async function sendRestore(
  client: StudioClient,
  restore: Restore,
  onSent?: (result: SubmitResult) => void,
): Promise<SubmitResult> {
  if (restore.kind === 'postprocess') {
    return sendResubmit(client, restore, onSent);
  }
  const result = await client.generate.more({ turnId: restore.turnId, seeds: restore.seeds });
  onSent?.(result);
  return result;
}
