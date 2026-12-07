import { LLM_ALIAS } from '../domain/args.ts';
import { profileById, resolveSampling } from '../domain/profiles.ts';

import type { LlmSampling, LlmSettings } from '../../prompts/index.ts';
import type { PromptSampling } from '@onart/contracts';
import type { Context } from './llm-runtime-context.ts';

/** The sampling a request to the studio's server carries (everything but the temperature). */
const samplingOf = (send: Omit<PromptSampling, 'temperature'>): LlmSampling => ({
  ...(send.topP === undefined ? {} : { topP: send.topP }),
  ...(send.topK === undefined ? {} : { topK: send.topK }),
  ...(send.minP === undefined ? {} : { minP: send.minP }),
  ...(send.presencePenalty === undefined ? {} : { presencePenalty: send.presencePenalty }),
});

/**
 * An external server's settings with what the call's own sampling moved: its temperature, and every other value the call brought
 * (`sampling`), nothing more: a value nobody moved is never sent, so the server's own default applies.
 */
const external = (
  settings: LlmSettings,
  call: PromptSampling | undefined,
  ofSomeoneElse: boolean,
): LlmSettings => {
  const { temperature, ...rest } = call ?? {};
  // what the user set for this server, with what the call moved over it
  const sampling = { ...settings.sampling, ...samplingOf(rest) };
  return {
    ...settings,
    ...(ofSomeoneElse ? { external: true } : {}),
    ...(temperature === undefined ? {} : { temperature }),
    ...(Object.keys(sampling).length === 0 ? {} : { sampling }),
  };
};

/**
 * The settings of the prompt use cases: the studio's server (port, alias, the model's sampling) or the external one. The
 * call's model (`ctx.inCall`) is the one that runs, so a stale settings change does not move a call to another model.
 * `call` is the helper call's own sampling: the request layer of `resolveSampling`; an external server takes
 * what it moved, and no value it did not.
 */
export const clientSettings = async (ctx: Context, call?: PromptSampling): Promise<LlmSettings> => {
  const cfg = ctx.deps.config();
  if (cfg.source === 'external') {
    return external(cfg.external, call, true);
  }
  const installed =
    ctx.inCall?.installed ??
    (cfg.active === undefined
      ? undefined
      : (await ctx.deps.catalog.resolve(cfg.active))?.installed);
  const port = ctx.supervisor.status().port ?? ctx.deps.ports[0];
  const baseUrl = `http://127.0.0.1:${String(port)}/v1`;
  if (installed === undefined) {
    return external({ ...cfg.external, baseUrl, model: LLM_ALIAS }, call, false);
  }
  const { send } = resolveSampling(
    profileById(installed.profile).sampling,
    installed.overrides,
    call,
  );
  return {
    baseUrl,
    model: LLM_ALIAS,
    temperature: send.temperature,
    sampling: samplingOf(send),
    contextTokens: installed.effective.context,
    timeoutMs: cfg.external.timeoutMs,
  };
};
