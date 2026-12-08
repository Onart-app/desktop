import { AppError } from '@onart/contracts';

import { keyOf, NO_VRAM, refusal, resolveDesired, serverGone } from './llm-desired.ts';
import { look, startInLease } from './llm-load.ts';
import { publish } from './llm-status.ts';

import type { LlmResolved } from './llm-catalog.ts';
import type { Context } from './llm-runtime-context.ts';
import type { LlmCallLease, LlmLeaseNeed } from './llm-runtime-types.ts';
import type { LlmTask } from '@onart/contracts';

// A call to the helper: what it asks of the lane, the check at its turn, the run, and the
// `load` lease that goes before its own when the server is parked, absent under «Мовні моделі: Автоматично» or stale.

/**
 * What a call to the helper asks of the GPU lane now (`LlmRuntime.needMb`): nothing, because a call never loads the
 * studio's server. An external server asks the queue's default — unless it does not answer, when the call is
 * refused at once and no engine model is unloaded for it.
 */
export const needAtCall = async (ctx: Context): Promise<LlmLeaseNeed> => {
  const desired = await resolveDesired(ctx.deps, ctx.forceCpu);
  if (desired.kind === 'external') {
    return (await ctx.deps.externalReachable?.()) === false ? NO_VRAM : {};
  }
  return NO_VRAM;
};

/**
 * The check of a call: a running server answers, whatever the settings now name (the call goes to the
 * model that runs); a server that is not running refuses with `not-loaded` and queues nothing. Returns the model that
 * runs, so the call's settings use it.
 */
export const requireReady = async (ctx: Context): Promise<LlmResolved | undefined> => {
  if (ctx.deps.config().source === 'external') {
    return undefined;
  }
  const base = ctx.supervisor.status();
  if (base.state === 'ready' && base.model !== undefined) {
    const running = await ctx.deps.catalog.resolve(base.model);
    if (running !== undefined) {
      return running;
    }
  }
  const desired = await look(ctx);
  if (desired.kind === 'no-model' || desired.kind === 'no-engine') {
    publish(ctx);
    throw refusal(desired.kind);
  }
  if (base.state === 'failed') {
    throw new AppError('LLM_UNAVAILABLE', 'The helper did not start', {
      details: { reason: 'failed', failure: base.reason ?? 'other' },
    });
  }
  throw new AppError('LLM_UNAVAILABLE', 'The helper is not loaded: load it first', {
    details: { reason: 'not-loaded' },
  });
};

/**
 * Whether the call must bring the server up first: it is stopped and parked (both modes) or the switch «Мовні моделі:
 * Автоматично» is on; or it runs but is stale (another model is chosen) under the switch. A failed or starting server needs
 * nothing: a failure refuses the call, and a start in flight is waited for by the lane.
 */
const needsStart = async (ctx: Context): Promise<boolean> => {
  if (ctx.deps.config().source === 'external') {
    return false;
  }
  const auto = ctx.deps.autoLoad?.() === true;
  const { state } = ctx.supervisor.status();
  if (state === 'stopped') {
    return ctx.parked || auto;
  }
  if (state !== 'ready' || !auto) {
    return false;
  }
  const desired = await look(ctx);
  return desired.kind === 'studio' && keyOf(desired) !== ctx.knownKey;
};

/** The call's turn: bring the server up when it needs that, check it runs, run the call, and count a dead server as a crash. */
const callInTurn = async <T>(
  ctx: Context,
  signal: AbortSignal | undefined,
  call: () => Promise<T>,
  author: LlmTask['author'] | undefined,
): Promise<T> => {
  if (author !== undefined && (await needsStart(ctx))) {
    // the call's lease holds the lane: the server comes up inside it, so a parked helper never refuses a call
    ctx.cause = { kind: 'auto', by: author, at: ctx.deps.clock.now().toISOString() };
    await startInLease(ctx, signal ?? new AbortController().signal);
  }
  const mine = await requireReady(ctx);
  ctx.inCall = mine;
  try {
    return await call();
  } catch (error) {
    if (ctx.deps.config().source === 'studio' && serverGone(error)) {
      await ctx.supervisor.noteCallFailure();
    }
    throw error;
  } finally {
    if (ctx.inCall === mine) {
      ctx.inCall = undefined;
    }
  }
};

/**
 * One call to the helper: from the start of its turn the helper is in use (`ctx.callsInTurn`), so an unload, a park and the delete of
 * the model's file refuse while the call checks, starts the server or runs, never racing it. The model the call runs on is what
 * `clientSettings` describes. The GPU lane runs one call at a time, so one slot for it is enough.
 */
export const runCall = async <T>(
  ctx: Context,
  signal: AbortSignal | undefined,
  call: () => Promise<T>,
  author?: LlmTask['author'],
): Promise<T> => {
  if (signal?.aborted === true) {
    throw new AppError('CANCELLED', 'The call was cancelled');
  }
  ctx.callsInTurn += 1;
  try {
    return await callInTurn(ctx, signal, call, author);
  } finally {
    ctx.callsInTurn -= 1;
  }
};

/**
 * One call to the helper as a GPU lease: the same as `withGpu` with {@link runCall}, which also brings the
 * server up inside the lease when the call needs it.
 */
export const leasedCall = <T>(
  ctx: Context,
  options: LlmCallLease,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> =>
  ctx.deps.lease((turn) => runCall(ctx, turn, () => work(turn), options.lease.author), options);
