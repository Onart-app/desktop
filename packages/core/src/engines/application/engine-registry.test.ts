import { DOOR_REFUSAL } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { assertEngineInUse } from './engine-registry.ts';

/** What `assertEngineInUse` throws for an entry, or undefined when it lets it pass. */
const refusalOf = (entry: Parameters<typeof assertEngineInUse>[0]): unknown => {
  try {
    assertEngineInUse(entry, { model: 'qwen' });
    return undefined;
  } catch (error) {
    return error;
  }
};

describe('assertEngineInUse', () => {
  it('lets an engine in use, and one that is not set up, pass', () => {
    expect(refusalOf({})).toBeUndefined();
    expect(refusalOf(undefined)).toBeUndefined();
  });

  it('refuses an engine out of use with the reason it was given, the caller’s details and a hint', () => {
    expect(
      refusalOf({
        suspended: 'ComfyUI is not installed',
        suspendedReason: DOOR_REFUSAL.engineMissing,
      }),
    ).toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: 'ComfyUI is not installed',
      details: {
        model: 'qwen',
        reason: 'engine-missing',
        hint: expect.stringContaining('not installed') as string,
      },
    });
  });

  it('reads an install or sync that gave no reason as «installing»', () => {
    expect(refusalOf({ suspended: 'being installed' })).toMatchObject({
      details: { reason: 'engine-installing', hint: expect.stringContaining('wait') as string },
    });
  });
});
