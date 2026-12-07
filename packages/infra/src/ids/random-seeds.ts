import { randomInt } from 'node:crypto';

import { SEED_LIMIT } from '@onart/contracts';

import type { SeedSource } from '@onart/core';

/** The `SeedSource` of requests that name no seed: uniform 31-bit integers from crypto. */
export const randomSeeds: SeedSource = { next: () => randomInt(SEED_LIMIT) };
