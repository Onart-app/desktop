import { foldText } from '@onart/contracts';

/** A model as the search knows it: its id and the name the user reads. */
export interface QueryModel {
  readonly id: string;
  readonly label: string;
}

/**
 * One word of a search, as the repository matches it: `text` (folded) is a part of the prompt, the file name, the import's name or the
 * model's id; `models` are the ids of the models whose name or id holds it; `seed` is the number the word is, when it is a whole one.
 */
export interface QueryTerm {
  readonly text: string;
  readonly models: readonly string[];
  readonly seed?: number | undefined;
}

/** The most digits a seed has (a 32-bit number): a longer run of digits is not a seed. */
const SEED_DIGITS = 10;

/**
 * The words of a search text, each to match one field of a frame: the prompt, the model's name or id, the file or import
 * name (a part, in any letter case), or the seed (the whole number, never a part of it). A frame matches when every word matches. A
 * blank text has no words, so it filters nothing. The one place the rule's words are cut and the model names resolved; the repository
 * only applies them.
 */
export function queryTerms(query: string, models: readonly QueryModel[]): QueryTerm[] {
  const words = [
    ...new Set(
      foldText(query)
        .split(/\s+/u)
        .filter((word) => word !== ''),
    ),
  ];
  return words.map((text) => {
    const wholeSeed = /^\d+$/u.test(text) && text.length <= SEED_DIGITS;
    return {
      text,
      models: models
        .filter(
          (model) => foldText(model.id).includes(text) || foldText(model.label).includes(text),
        )
        .map((model) => model.id),
      ...(wholeSeed ? { seed: Number(text) } : {}),
    };
  });
}
