import { describe, expect, it } from 'vitest';

import { checkFields, requireAbsolute, requireImageInput, waitTimeoutField } from './schemas.ts';
import { isAbsolutePath } from '../path-input.ts';
import { TOOLS } from './server.ts';

describe('absolute paths', () => {
  it.each(['E:\\out\\a.png', '\\\\wsl.localhost\\Ubuntu\\x', '/home/me/a.png'])(
    'accepts %s',
    (path) => {
      expect(isAbsolutePath(path)).toBe(true);
    },
  );

  it.each(['a.png', '//server/share', '', 'C:a.png'])('refuses %s', (path) => {
    expect(isAbsolutePath(path)).toBe(false);
  });

  it('names the field of a relative path', () => {
    expect(requireAbsolute('root', 'out')).toMatchObject({
      exitCode: 1,
      error: {
        code: 'INVALID_INPUT',
        message: expect.stringContaining('root "out" is not an absolute path') as unknown,
      },
    });
    expect(requireAbsolute('root', undefined)).toBeUndefined();
  });

  it('lets an image input be an id or an absolute path', () => {
    expect(requireImageInput('refs', 'frm_0123456789')).toBeUndefined();
    expect(requireImageInput('refs', 'ast_0123456789')).toBeUndefined();
    expect(requireImageInput('refs', '/mnt/e/a.png')).toBeUndefined();
    expect(requireImageInput('refs', 'a.png')).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
});

describe('checkFields', () => {
  const rows = { one: { required: ['a'], optional: ['b'] }, none: {} };

  it('passes the fields of the row and the action itself', () => {
    expect(checkFields('t', 'one', { action: 'one', a: 1, b: undefined }, rows)).toBeUndefined();
  });

  it('names a stray field, a missing required one and an unknown action', () => {
    expect(checkFields('t', 'none', { c: 1 }, rows)?.error.message).toMatch(
      /"c" does not apply.*no fields/,
    );
    expect(checkFields('t', 'one', {}, rows)?.error.message).toMatch(/needs "a"/);
    expect(checkFields('t', 'zzz', {}, rows)?.error.message).toMatch(/unknown action "zzz"/);
  });
});

describe('tool inputs', () => {
  it('every tool refuses a key it does not declare (never dropped silently)', () => {
    expect(TOOLS.length).toBeGreaterThan(0);
    for (const tool of TOOLS) {
      const parsed = tool.input.safeParse({ seeds: 42, wait_timeout: 30 });
      expect(parsed.success, tool.name).toBe(false);
      expect(JSON.stringify(tool.input.toJSONSchema()), tool.name).toContain(
        '"additionalProperties":false',
      );
    }
  });
});

describe('waitTimeoutField', () => {
  it('describes the jobs run-out by default and takes the text of another tool', () => {
    expect(waitTimeoutField(600).description).toMatch(/status "running" and the turn id/);
    expect(waitTimeoutField(600, 'it returns "timeout"').description).toMatch(
      /runs out it returns "timeout"\.$/,
    );
  });
});
