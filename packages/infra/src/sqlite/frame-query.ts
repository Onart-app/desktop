import { foldText } from '@onart/contracts';

import type { Where } from './where.ts';
import type { QueryTerm } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

/** The SQL function that folds a text's letter case as the search's words are folded (SQLite's own `lower()` folds ASCII only). */
const FOLD = 'fold_text';

/** Registers `fold_text` on `db`: the search compares folded texts, so Cyrillic in another case matches. */
export const registerFold = (db: DatabaseSync): void => {
  db.function(FOLD, { deterministic: true }, (text) =>
    typeof text === 'string' ? foldText(text) : text,
  );
};

/** The fields of a row a word is a part of: the prompt, the model's id, the file name, the import's name. */
const TEXT_FIELDS = [
  "json_extract(data, '$.prompt')",
  "json_extract(data, '$.model')",
  'base_name',
  "json_extract(data, '$.upload.name')",
] as const;

/**
 * Keeps in `where` only the rows every term of `query` matches: one of the text fields holds the word, or the model is
 * one whose name core found for it, or the seed is the word's whole number. No clause for no terms. `registerFold` must have run on the database.
 */
export const andQuery = (where: Where, query: readonly QueryTerm[] | undefined): void => {
  for (const term of query ?? []) {
    const parts = TEXT_FIELDS.map((field) => `instr(${FOLD}(${field}), ?) > 0`);
    const params: (string | number)[] = TEXT_FIELDS.map(() => term.text);
    if (term.models.length > 0) {
      parts.push(`json_extract(data, '$.model') IN (SELECT value FROM json_each(?))`);
      params.push(JSON.stringify(term.models));
    }
    if (term.seed !== undefined) {
      parts.push("json_extract(data, '$.seed') = ?");
      params.push(term.seed);
    }
    where.and(`(${parts.join(' OR ')})`, ...params);
  }
};
