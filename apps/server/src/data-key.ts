import { resolve } from 'node:path';

import { dataKeyOfPath } from '@onart/contracts';

/**
 * The short key of a data folder, as `/health` reports it (the recipe is the contract's `dataKeyOfPath`, which the shell also
 * applies to know its own studio): two spellings of one folder give one key and two folders give two. The launcher joins a studio
 * only when the keys are equal: another key is another copy of Onart.
 */
export const dataKeyOf = (dataDir: string): string => dataKeyOfPath(resolve(dataDir));
