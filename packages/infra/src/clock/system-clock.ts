import type { Clock } from '@onart/core';

/** The real `Clock`: the machine's time. */
export const systemClock: Clock = { now: () => new Date() };
