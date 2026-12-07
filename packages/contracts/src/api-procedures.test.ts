import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { contractProcedure, contractProcedures } from './api-procedures.ts';

/** The input side of a procedure as `onart api --list` prints it. */
const inputSchemaOf = (name: string): Record<string, unknown> => {
  const input = contractProcedure(name)?.input;
  if (input === undefined) {
    throw new Error(`${name} takes no input`);
  }
  return z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' });
};

describe('contractProcedures', () => {
  it('turns every input into JSON Schema, with the path and file fields marked for the doors', () => {
    for (const { input } of contractProcedures()) {
      if (input !== undefined) {
        expect(() => z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' })).not.toThrow();
      }
    }
    expect(inputSchemaOf('assets.import')).toMatchObject({
      properties: { path: { format: 'path' } },
    });
    expect(inputSchemaOf('projects.add')).toMatchObject({
      properties: { outputRoot: { format: 'path' } },
    });
    // the folder schemas trim and then check: the tag is on the input side, a reset value of a path setting is no path
    expect(inputSchemaOf('gallery.move')).toMatchObject({
      properties: { from: { format: 'path' }, to: { format: 'path' } },
    });
    expect(inputSchemaOf('settings.set')).toMatchObject({
      properties: { paths: { properties: { gallery: { anyOf: [{}, { format: 'path' }] } } } },
    });
    expect(inputSchemaOf('assets.upload')).toMatchObject({
      properties: { file: { format: 'binary' } },
    });
    expect(inputSchemaOf('frames.import')).toMatchObject({
      properties: { files: { items: { format: 'binary' } } },
    });
  });
});
