import { ID_ALPHABET } from '@onart/contracts';

/** A well-formed id with `prefix` (`frm`, `trn`, `prj`, `job`, `thr`): ten characters of the id alphabet that count up. */
export const fakeId = (prefix: string, n: number): string => {
  let rest = n;
  let tail = '';
  for (let i = 0; i < 10; i += 1) {
    tail = `${ID_ALPHABET.charAt(rest % ID_ALPHABET.length)}${tail}`;
    rest = Math.floor(rest / ID_ALPHABET.length);
  }
  return `${prefix}_${tail}`;
};
