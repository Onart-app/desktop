import { AppError } from '@onart/contracts';

import { findLoraName } from '../../loras/index.ts';
import { cardSettings } from '../domain/settings-lines.ts';
import { readmeOf } from './lora-briefs.ts';

import type { CardSettings } from '../domain/settings-lines.ts';
import type { LoraBriefsDeps } from './lora-briefs.ts';
import type { HeaderRecommended, LoraCatalog } from '../../loras/index.ts';
import type {
  LoraEntry,
  LoraRecommendation,
  LoraRecommendedInput,
  Manifest,
  ModelInfo,
} from '@onart/contracts';

/** What `makeLoraRecommended` needs. */
export interface LoraRecommendedDeps extends Pick<LoraBriefsDeps, 'origins' | 'cache'> {
  /** The installed files and what each header recommends. */
  catalog: Pick<LoraCatalog, 'list' | 'recommended'>;
  manifests: (model: string) => Manifest | undefined;
  /** The model as the panel sees it: the samplers and schedulers a card's words are matched against. */
  describe: (manifest: Manifest) => ModelInfo;
}

/** Answers `loras.recommended`. */
export type LoraRecommended = (input: LoraRecommendedInput) => Promise<LoraRecommendation>;

type Stated = Pick<
  LoraRecommendation,
  'strength' | 'steps' | 'cfg' | 'sampler' | 'scheduler' | 'longSide'
>;

/** A value read by `source`, with its line. */
const tagged = <T>(
  own: { value: T; line: string } | undefined,
  source: 'file' | 'readme',
): { value: T; source: 'file' | 'readme'; line: string } | undefined =>
  own === undefined ? undefined : { value: own.value, source, line: own.line };

/** Each value with its source: the file's header stands over the card where both state one. */
const merged = (header: HeaderRecommended, card: CardSettings): Stated => {
  const entries = {
    strength: tagged(header.strength, 'file') ?? tagged(card.strength, 'readme'),
    steps: tagged(header.steps, 'file') ?? tagged(card.steps, 'readme'),
    cfg: tagged(card.cfg, 'readme'),
    sampler: tagged(card.sampler, 'readme'),
    scheduler: tagged(card.scheduler, 'readme'),
    longSide: tagged(card.longSide, 'readme'),
  };
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
};

/** The trigger words the panel may add to a prompt: every source but `examples`, a guess that would hijack the subject. */
const wordsOf = (entry: LoraEntry): Pick<LoraRecommendation, 'triggerWords' | 'triggerSource'> =>
  entry.triggerSource === null || entry.triggerSource === 'examples'
    ? { triggerWords: [], triggerSource: null }
    : { triggerWords: entry.triggerWords, triggerSource: entry.triggerSource };

/**
 * Builds `loras.recommended`: for one installed file, what its own header and its kept card recommend for drawing on `model`:
 * the header's values first, the card's lines where the header is silent, a sampler or scheduler only when the model
 * lists it, and the effective trigger words. Nothing is read from the network and the catalog scan reads no card.
 * @throws {AppError} `NOT_FOUND` for an unknown model or a LoRA that is not installed.
 */
export const makeLoraRecommended =
  (deps: LoraRecommendedDeps): LoraRecommended =>
  async ({ model, name }) => {
    const manifest = deps.manifests(model);
    if (manifest === undefined) {
      throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
    }
    const entries = await deps.catalog.list(manifest);
    const found = entries.find(
      (one) =>
        one.name ===
        findLoraName(
          entries.map((e) => e.name),
          name,
        ),
    );
    if (found === undefined) {
      throw new AppError('NOT_FOUND', `No LoRA ${name} in the LoRA folders`, { details: { name } });
    }
    const readme = await readmeOf(deps, found);
    const info = deps.describe(manifest);
    const card = cardSettings(readme ?? '', found.name, info);
    const header = (await deps.catalog.recommended(found.name)) ?? {};
    return { name: found.name, ...merged(header, card), ...wordsOf(found) };
  };
