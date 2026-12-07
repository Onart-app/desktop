import { ownChoice } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';
import type { ModelInfo } from '@onart/contracts';

/** The two choices the menus draw: «Семплер» and «Планувальник». */
export type SamplingKind = 'sampler' | 'scheduler';

/**
 * What each option gives, in a few plain words, keyed by the engine's own name. The words are ours (neither the engine nor Hugging Face
 * has any) and decide nothing: a name with no row is offered with no words, and works.
 */
const wordsOf = (kind: SamplingKind): ReadonlyMap<string, string> => {
  const t = w().web.entities.diffusion.sampling;
  return new Map(Object.entries(kind === 'sampler' ? t.samplers : t.schedulers));
};

/** The action row that returns a cell to the model's own pick. */
const RESET = 'reset';

/**
 * The menu of one choice: the model's own pick first, wearing the crown, then what else suits it, then every other name the engine
 * offers under a head, so nothing is taken away. Each option carries its words when we have them. When `current` departs from the
 * model's pick, the menu ends with the way back, «Як у моделі: …» (an action row); pass nothing where a cell has no
 * pick of its own to return to (a saved profile's page). `own` is the row that wears the crown, where it is not the head of the list (a
 * model's page, whose list starts with the user's departure).
 */
export function samplingEntries(
  info: Pick<ModelInfo, 'samplers' | 'schedulers' | 'suited'>,
  kind: SamplingKind,
  current?: string | null,
  own: string | null = ownChoice(info, kind),
): MenuEntry[] {
  const offered = kind === 'sampler' ? info.samplers : info.schedulers;
  const suited = (kind === 'sampler' ? info.suited?.samplers : info.suited?.schedulers) ?? offered;
  const known = wordsOf(kind);
  const row = (value: string): MenuEntry => {
    const words = known.get(value);
    return {
      value,
      label: value,
      ...(value === own ? { icon: 'recommended-file' as const } : {}),
      ...(words === undefined ? {} : { words }),
    };
  };
  // the pick stands with what suits even when the user moved it (a recommended sampler of his own) to a name the model did not list
  const suits = (name: string): boolean => name === own || suited.includes(name);
  const first = offered.filter(suits);
  const others = offered.filter((name) => !suits(name));
  const back: MenuEntry[] =
    own === null || current === undefined || current === null || current === own
      ? []
      : [
          'sep',
          {
            value: RESET,
            label: w().web.entities.diffusion.sampling.backToModel(own),
            icon: 'revert',
            action: true,
          },
        ];
  return [
    ...first.map(row),
    ...(others.length === 0
      ? []
      : ['sep' as const, { head: w().web.entities.diffusion.sampling.others }, ...others.map(row)]),
    ...back,
  ];
}
