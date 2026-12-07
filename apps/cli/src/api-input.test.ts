import { contractProcedure } from '@onart/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { prepareInput } from './api-input.ts';

const PATHS = { cwd: '/mnt/e/Studio', distro: 'Ubuntu', absoluteOnly: false };

/** The procedure's input as `onart api` reads it, then prepared. */
const prepared = (procedure: string, input: unknown): Promise<unknown> => {
  const schema = contractProcedure(procedure)?.input;
  if (schema === undefined) {
    throw new Error(`${procedure} takes no input`);
  }
  return prepareInput(
    z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }),
    input,
    PATHS,
  );
};

describe('prepareInput', () => {
  it('translates a folder typed in any form and keeps the empty string that resets a path setting', async () => {
    expect(await prepared('gallery.move', { from: '/mnt/e/Old', to: 'E:/New' })).toEqual({
      from: 'E:\\Old',
      to: 'E:\\New',
    });
    expect(
      await prepared('settings.set', { paths: { gallery: '/mnt/e/Pics', models: '' } }),
    ).toEqual({
      paths: { gallery: 'E:\\Pics', models: '' },
    });
  });
});
