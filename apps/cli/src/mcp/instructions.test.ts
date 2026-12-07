import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { INSTRUCTIONS, MAX_INSTRUCTIONS_CHARS } from './instructions.ts';
import { SERVER_NAME, TOOLS } from './server.ts';

/** The tools of `TOOLS` the finished server offers; the instructions name them all. */
const PLANNED_TOOLS = [
  'studio',
  'projects',
  'models',
  'generate',
  'jobs',
  'frames',
  'postprocess',
  'feed',
];

const NAME = /^[A-Za-z0-9_.-]{1,64}$/;

describe('the instructions', () => {
  it(`hold ${String(MAX_INSTRUCTIONS_CHARS)} characters`, () => {
    expect(INSTRUCTIONS.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS_CHARS);
  });

  it('name every tool of the server', () => {
    for (const tool of TOOLS) {
      expect(INSTRUCTIONS, tool.name).toContain(tool.name);
    }
    for (const name of PLANNED_TOOLS) {
      expect(INSTRUCTIONS, name).toContain(name);
    }
  });
});

describe('the registry', () => {
  it('keeps every tool name, field name and full name within Claude Code limits', () => {
    for (const tool of TOOLS) {
      expect(tool.name, tool.name).toMatch(NAME);
      expect(`mcp__${SERVER_NAME}__${tool.name}`.length).toBeLessThanOrEqual(128);
      expect(tool.name).toBe(tool.name.toLowerCase());
      for (const field of Object.keys(tool.input.shape)) {
        expect(field, `${tool.name}.${field}`).toMatch(NAME);
      }
    }
  });

  it('gives every tool a flat object input with no root anyOf, oneOf or allOf', () => {
    for (const tool of TOOLS) {
      const schema = z.toJSONSchema(tool.input) as Record<string, unknown>;
      expect(schema.type, tool.name).toBe('object');
      for (const key of ['anyOf', 'oneOf', 'allOf']) {
        expect(schema, `${tool.name} ${key}`).not.toHaveProperty(key);
      }
    }
  });

  it('describes every tool and every field, and sets every annotation hint', () => {
    for (const tool of TOOLS) {
      expect(tool.description.length, tool.name).toBeGreaterThan(20);
      for (const [field, schema] of Object.entries<z.ZodType>(tool.input.shape)) {
        expect(schema.description, `${tool.name}.${field}`).toBeTruthy();
      }
      expect(tool.annotations.openWorldHint, tool.name).toBe(false);
      expect(typeof tool.annotations.readOnlyHint, tool.name).toBe('boolean');
      expect(typeof tool.annotations.destructiveHint, tool.name).toBe('boolean');
    }
  });

  it('has no duplicate names', () => {
    expect(new Set(TOOLS.map((tool) => tool.name)).size).toBe(TOOLS.length);
  });
});
