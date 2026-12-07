import { describe, expect, it } from 'vitest';

import { authorOf, defaultAuthor } from './author.ts';

describe('defaultAuthor', () => {
  it('prefers --author', () => {
    expect(defaultAuthor({ CLAUDE_PROJECT_DIR: '/mnt/e/Other' }, 'agent:fern')).toBe('agent:fern');
  });

  it('refuses an --author that is not an agent, the user included', () => {
    expect(() => defaultAuthor({}, 'user')).toThrow(RangeError);
  });

  it('takes the slug of the project folder Claude Code names (either path form)', () => {
    expect(defaultAuthor({ CLAUDE_PROJECT_DIR: '/mnt/e/My Project/' })).toBe('agent:my-project');
    expect(defaultAuthor({ CLAUDE_PROJECT_DIR: 'E:\\fern\\My_Book' })).toBe('agent:my-book');
  });

  it('falls back to agent:mcp with no usable folder', () => {
    expect(defaultAuthor({})).toBe('agent:mcp');
    expect(defaultAuthor({ CLAUDE_PROJECT_DIR: '/' })).toBe('agent:mcp');
    expect(defaultAuthor({ CLAUDE_PROJECT_DIR: '/x/---' })).toBe('agent:mcp');
  });
});

describe('authorOf', () => {
  it('uses the call, else the default, and never lets an agent sign as the user', () => {
    expect(authorOf('agent:a', undefined)).toBe('agent:a');
    expect(authorOf('agent:a', 'agent:b')).toBe('agent:b');
    expect(authorOf('agent:a', 'user')).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
  });
});
