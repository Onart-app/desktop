import { describe, expect, it } from 'vitest';

import { takeAgentSecrets, TOKEN_ENV } from './secrets.ts';

describe('takeAgentSecrets', () => {
  it('reads the token and deletes it from the environment (amendment 11)', () => {
    const env: Record<string, string | undefined> = { [TOKEN_ENV]: 'a'.repeat(64), PATH: 'C:\\x' };
    expect(takeAgentSecrets(env)).toEqual({ token: 'a'.repeat(64) });
    expect(env).toEqual({ PATH: 'C:\\x' });
    expect(TOKEN_ENV in env).toBe(false);
  });

  it('answers undefined for what is not set or empty, and still cleans the environment', () => {
    const env: Record<string, string | undefined> = { [TOKEN_ENV]: '' };
    expect(takeAgentSecrets(env)).toEqual({ token: undefined });
    expect(Object.keys(env)).toEqual([]);
    expect(takeAgentSecrets({})).toEqual({ token: undefined });
  });

  it('works on the real process.env too, so a child process never inherits the token', () => {
    process.env[TOKEN_ENV] = 'c'.repeat(64);
    const { token } = takeAgentSecrets(process.env);
    expect(token).toBe('c'.repeat(64));
    expect(process.env[TOKEN_ENV]).toBeUndefined();
  });
});
