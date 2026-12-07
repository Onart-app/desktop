import { w } from '../../shared/i18n/index.ts';

import type { UiFill } from '@onart/contracts';

/** The panel's word for each field a fill may carry: the history row says what changed in the words the panel shows. */
const fieldWords = (): Readonly<Record<keyof UiFill, string>> => {
  const field = w().web.features.compose.field;
  return {
    prompt: field.prompt,
    negative: field.negative,
    model: w().common.modelNoun,
    profile: field.profile,
    aspect: field.aspect,
    size: field.size,
    width: field.size,
    height: field.size,
    count: field.count,
    seed: 'seed',
    steps: field.steps,
    cfg: 'CFG',
    sampler: field.sampler,
    scheduler: field.scheduler,
    params: field.params,
    loras: w().common.lora,
    refs: field.refs,
    init: field.init,
    transparent: field.transparency,
    from: field.frameParams,
    refine: field.refine,
  };
};

/** How many words a row names before it says «ще n». */
const NAMED = 4;

/** The history row of an agent's fill: «Агент: промпт, модель, розмір», the fields it changed. */
export function fillLabel(fill: UiFill): string {
  const table = fieldWords();
  const words = [
    ...new Set(
      (Object.keys(fill) as (keyof UiFill)[]).flatMap((key) =>
        fill[key] === undefined ? [] : [table[key]],
      ),
    ),
  ];
  const more = words.length - NAMED;
  const list = words.slice(0, NAMED).join(', ');
  const row = w().web.features.compose;
  return more > 0 ? row.agentRowMore({ list, more }) : row.agentRow(list);
}
