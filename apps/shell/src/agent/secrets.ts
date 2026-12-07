/**
 * The agent API's secrets: the broker hands an agent instance its token
 * through `ONART_AGENT_TOKEN`. The environment is inherited by Electron's GPU and renderer
 * processes, and a sandboxed preload can read `process.env`, so the shell reads the value and
 * deletes it from the environment before `ready`. The user's window makes its own tokens (files,
 * `agent-start.ts`).
 */

/** The variable that carries the token. */
export const TOKEN_ENV = 'ONART_AGENT_TOKEN';

/** The shortest token the server accepts: 32 random bytes as hex are 64 characters. */
export const MIN_TOKEN_CHARS = 32;

/** The secrets taken from the environment. */
export interface AgentSecrets {
  readonly token: string | undefined;
}

const filled = (value: string | undefined): string | undefined =>
  value === undefined || value === '' ? undefined : value;

/** Reads the token from `env` and deletes it from there; call it before `app.whenReady()`. */
export const takeAgentSecrets = (env: Record<string, string | undefined>): AgentSecrets => {
  const secrets = { token: filled(env[TOKEN_ENV]) };
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the name is the constant above, deleting is the point
  delete env[TOKEN_ENV];
  return secrets;
};
