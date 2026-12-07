import { randomBytes } from 'node:crypto';

// The engine's door: the pack's `onart_ops/guard.py` answers 401 to every HTTP request and the
// websocket that does not carry the secret made for this engine start. The launcher makes it and holds it here by the
// port the engine listens on; the client (`comfyCall`, the socket hub) and the readiness probe read it from here. It lives
// in memory only: never in a log, an event, a file or a command line (the launcher hands it over in the environment).

/** The environment variable the launcher hands the secret to `launch.py` in (the same name in `engines/comfy/launch.py`). */
export const ENGINE_SECRET_ENV = 'ONART_ENGINE_SECRET';

/** The header every request to the engine carries (the same name in `onart_ops/guard.py`). */
export const ENGINE_SECRET_HEADER = 'x-onart-engine-secret';

/** The secret of the engine that listens on each port; at most one per port, so bounded by the ports an engine may take. */
const secrets = new Map<number, string>();

/** A fresh secret: 32 random bytes as hex (64 characters). */
export const newEngineSecret = (): string => randomBytes(32).toString('hex');

/** Holds `secret` as the one of the engine that is to listen on `port`, replacing the last engine's. */
export const holdEngineSecret = (port: number, secret: string): void => {
  secrets.set(port, secret);
};

/** Forgets the secret of the engine on `port` once that engine has ended, unless a newer one took the port (`secret` differs). */
export const releaseEngineSecret = (port: number, secret: string): void => {
  if (secrets.get(port) === secret) {
    secrets.delete(port);
  }
};

/** The headers that authorize a request to the engine on `port`: none while no engine holds a secret there. */
export const engineAuthHeaders = (port: number): Record<string, string> => {
  const secret = secrets.get(port);
  return secret === undefined ? {} : { [ENGINE_SECRET_HEADER]: secret };
};
