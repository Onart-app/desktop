import type { Context } from './llm-runtime-context.ts';
import type { LlmServerStatus } from '@onart/contracts';

// The status the runtime publishes (`llm.server`): the supervisor's state overlaid by what only the runtime knows (the
// source, a static `no-model` / `no-engine`, a queued load, a stale server). A separate module so the runtime stays
// within the file-size rule.

/** A status the runtime itself decides (external, static, waiting): `since` holds while the state does. */
const ownStatus = (
  ctx: Context,
  source: LlmServerStatus['source'],
  state: LlmServerStatus['state'],
  model?: string,
): LlmServerStatus => {
  const key = `${source}:${state}`;
  if (ctx.overlay.key !== key) {
    ctx.overlay = { key, since: ctx.deps.clock.now().toISOString() };
  }
  return { source, state, ...(model === undefined ? {} : { model }), since: ctx.overlay.since };
};

/** The server's state now: the supervisor's, overlaid by the source, a missing model or engine, and a queued load. */
/** The server's state now: the supervisor's, overlaid by the source, a missing model or engine, and a queued load. */
export const compose = (ctx: Context): LlmServerStatus => {
  const { source } = ctx.deps.config();
  if (source === 'external') {
    return ownStatus(ctx, source, 'stopped');
  }
  if (ctx.staticState !== undefined) {
    return ownStatus(ctx, source, ctx.staticState);
  }
  if (ctx.load !== undefined) {
    return ownStatus(ctx, source, 'waiting', ctx.wantedModel);
  }
  const base = ctx.supervisor.status();
  return { ...base, source, ...(base.state === 'ready' && ctx.stale ? { stale: true } : {}) };
};

/** Publishes the status when it changed since the last publish. */
export const publish = (ctx: Context): void => {
  const next = compose(ctx);
  const idle = ctx.load === undefined && ctx.loading === undefined;
  if (idle && (next.state === 'stopped' || next.state === 'failed')) {
    ctx.cause = undefined; // the act that started the server ends with it
  }
  const json = JSON.stringify(next);
  if (json !== ctx.published) {
    ctx.published = json;
    ctx.deps.onStatus(next);
  }
};
