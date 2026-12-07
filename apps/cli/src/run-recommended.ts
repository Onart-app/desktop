import {
  addTriggerWords,
  LoraRecommendationSchema,
  profileDifferences,
  recommendedApplied,
  recommendedProfile,
} from '@onart/contracts';

import { loraSpec, parseLoraSpec } from './run-input.ts';
import { ask } from './studio-call.ts';

import type { RunFlags } from './run-flags.ts';
import type { StudioContext } from './studio-call.ts';
import type {
  LoraRecommendation,
  LoraUse,
  ModelInfo,
  ModelProfileInfo,
  RecommendedProfile,
} from '@onart/contracts';

/** What `--lora-recommended` makes of a run: its options, its prompt and the words that say what was set. */
export interface RecommendedRun {
  readonly flags: RunFlags;
  readonly prompt: string;
  readonly warnings: readonly string[];
}

/** What the run already is, and what the caller gave by hand (which wins). */
interface RunBasis {
  readonly flags: RunFlags;
  readonly given: RunFlags;
  readonly prompt: string;
  readonly negativeOn: boolean;
}

/** What each LoRA of the run recommends on `model`, in the run's order. `NOT_FOUND` from the studio ends the command. */
const recommendationsOf = (
  ctx: StudioContext,
  model: string,
  uses: readonly LoraUse[],
): Promise<LoraRecommendation[]> =>
  Promise.all(
    uses.map((use) =>
      ask(ctx, 'loras.recommended', LoraRecommendationSchema, (client, options) =>
        client.loras.recommended({ model, name: use.name }, options),
      ),
    ),
  );

/** The built-in profile the run sits on: the one it names, else the model's default. */
const baseOf = (info: ModelInfo, name: string | undefined): ModelProfileInfo | undefined =>
  info.profiles.find((one) => one.name === name) ??
  info.profiles.find((one) => one.default === true) ??
  info.profiles.at(0);

/**
 * The sampling options the recommendation sets, as the panel sets them: the recommended values go through the profile's own path
 * (`recommendedApplied`, then only what differs from the profile, `profileDifferences`), so the cfg follows the negative prompt's rule.
 */
function samplingFlags(
  recommended: RecommendedProfile,
  info: ModelInfo,
  basis: Pick<RunBasis, 'flags' | 'negativeOn'>,
): RunFlags {
  const base = baseOf(info, basis.flags.profile);
  if (base === undefined) {
    return {};
  }
  const applied = recommendedApplied(recommended, base, info, basis.negativeOn);
  const { steps, cfg, sampler, scheduler } = profileDifferences(
    applied,
    base,
    info,
    basis.negativeOn,
  );
  return { steps, cfg, sampler, scheduler, size: applied.sizeBase };
}

/** The settings of `flags` the recommendation may replace: those the caller did not give by hand, and only the ones it states. */
const replaceable = (
  recommended: RecommendedProfile,
  sampling: RunFlags,
  given: RunFlags,
): RunFlags => ({
  ...(recommended.steps === undefined || given.steps !== undefined
    ? {}
    : { steps: sampling.steps }),
  ...(recommended.cfg === undefined || given.cfg !== undefined ? {} : { cfg: sampling.cfg }),
  ...(recommended.sampler === undefined || given.sampler !== undefined
    ? {}
    : { sampler: sampling.sampler }),
  ...(recommended.scheduler === undefined || given.scheduler !== undefined
    ? {}
    : { scheduler: sampling.scheduler }),
  ...(recommended.longSide === undefined ||
  [given.size, given.width, given.height].some((one) => one !== undefined)
    ? {}
    : { size: sampling.size, width: undefined, height: undefined }),
});

/** The run's LoRAs with each recommended strength given to a LoRA that came with none; a strength given by hand stays. */
const withStrengths = (
  specs: readonly string[] | undefined,
  recs: readonly LoraRecommendation[],
): string[] | undefined =>
  specs?.map((spec, at) => {
    const use = parseLoraSpec(spec);
    const strength = recs[at]?.strength?.value;
    return use.strength === undefined && strength !== undefined
      ? loraSpec({ ...use, strength })
      : spec;
  });

/** The line that says what the LoRAs recommended and what was left alone. */
const summary = (recommended: RecommendedProfile, added: readonly string[]): string => {
  const stated = [
    ...recommended.loras.map(({ name, strength }) => `${name} strength ${String(strength)}`),
    ...(['steps', 'cfg', 'sampler', 'scheduler', 'longSide'] as const).flatMap((key) =>
      recommended[key] === undefined ? [] : [`${key} ${String(recommended[key])}`],
    ),
    ...(added.length === 0 ? [] : [`prompt words ${added.join(', ')}`]),
  ];
  const left =
    recommended.conflicts.length === 0
      ? ''
      : `; the LoRAs disagree, left alone: ${recommended.conflicts.join(', ')}`;
  return stated.length === 0 && left === ''
    ? '--lora-recommended: the LoRAs state no recommended settings, nothing changed'
    : `--lora-recommended: ${stated.length === 0 ? 'nothing to set' : `applied ${stated.join(', ')}`}${left}`;
};

/**
 * What `--lora-recommended` does to a run: each LoRA given no strength gets the one it recommends, the settings
 * every LoRA agrees on go the way the panel sets them (`recommendedProfile`, `recommendedApplied`), and the trigger words not yet in the
 * prompt are added at its end. An option given by hand wins; nothing recommended changes nothing and says so. The run's LoRAs
 * are `recs`, in the order of `basis.flags.lora`.
 */
function recommendedRun(
  recs: readonly LoraRecommendation[],
  info: ModelInfo,
  basis: RunBasis,
): RecommendedRun {
  const recommended = recommendedProfile(recs, info);
  const sampling = samplingFlags(recommended, info, basis);
  const words = addTriggerWords(basis.prompt, recommended.triggerWords);
  return {
    flags: {
      ...basis.flags,
      ...replaceable(recommended, sampling, basis.given),
      lora: withStrengths(basis.flags.lora, recs),
    },
    prompt: words.text,
    warnings: [summary(recommended, words.added)],
  };
}

/**
 * `recommendedRun` for a run on `model`: asks the studio what each LoRA recommends. A model the studio does not list, or a run
 * with no LoRA, changes nothing and says so.
 * @throws {CliAbort} when a studio call fails (`NOT_FOUND` for a LoRA that is not installed).
 */
export async function recommendedFor(
  ctx: StudioContext,
  run: { model: string; info: ModelInfo | undefined; uses: readonly LoraUse[]; basis: RunBasis },
): Promise<RecommendedRun> {
  const { model, info, uses, basis } = run;
  if (info === undefined || uses.length === 0) {
    const why = info === undefined ? `${model} is not listed` : 'the run has no --lora';
    return {
      flags: basis.flags,
      prompt: basis.prompt,
      warnings: [`--lora-recommended: ${why}, nothing changed`],
    };
  }
  return recommendedRun(await recommendationsOf(ctx, model, uses), info, basis);
}
