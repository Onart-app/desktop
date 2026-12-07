import { getRandomValues } from 'node:crypto';

import { ID_ALPHABET, ID_PREFIXES, ID_RANDOM_LENGTH } from '@onart/contracts';

import type { IdGen, IdKind, IdOf } from '@onart/core';

/**
 * The real `IdGen`: `<prefix>_` plus `ID_RANDOM_LENGTH` Crockford
 * base32 characters from crypto randomness — 50 bits, so a clash is not a practical concern
 * for one studio (SQLite's primary keys would refuse one anyway). Each byte's low 5 bits pick
 * a character: 256 is a multiple of 32, so every character is equally likely.
 */
export const randomIds: IdGen = {
  next: <K extends IdKind>(kind: K): IdOf<K> => {
    const bytes = getRandomValues(new Uint8Array(ID_RANDOM_LENGTH));
    let random = '';
    for (const byte of bytes) {
      random += ID_ALPHABET.charAt(byte & 31);
    }
    // A template literal widens to `string`; prefix + `_` is exactly `IdOf<K>`.
    return `${ID_PREFIXES[kind]}_${random}` as IdOf<K>;
  },
};
