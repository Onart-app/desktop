import type { IncomingMessage, ServerResponse } from 'node:http';

/** What the fake Hugging Face answers a bearer it does not know, as the real one does. */
const UNKNOWN_TOKEN = 'Invalid credentials in Authorization header';

/**
 * What the fake Hugging Face says of a request's bearer before anything else: `GET /api/whoami-v2` takes `token` alone, and a bearer it does
 * not know is answered 401 everywhere but the CDN, as Hugging Face answers a token it does not take. `true` when it answered.
 */
export const answersBearer = (
  token: string | undefined,
  url: URL,
  request: IncomingMessage,
  response: ServerResponse,
): boolean => {
  const bearer = request.headers.authorization;
  const known = bearer === undefined || bearer === `Bearer ${token ?? ''}`;
  const whoami = url.pathname === '/api/whoami-v2';
  if (!whoami && (known || url.pathname.startsWith('/cdn/'))) {
    return false;
  }
  const accepted = whoami && bearer !== undefined && known;
  response
    .writeHead(accepted ? 200 : 401, {
      'content-type': 'application/json',
      ...(accepted ? {} : { 'x-error-message': UNKNOWN_TOKEN }),
    })
    .end(JSON.stringify(accepted ? { name: 'fake' } : { error: UNKNOWN_TOKEN }));
  return true;
};

/** A gated repo the fake serves files of: its id, and the words of the 403 it gives even a good token. */
interface GatedRepo {
  readonly id: string;
  readonly denies?: string;
}

/**
 * Whether a gated repo's file may be served: `token` as the bearer, and the repo not refusing the account; else it answers 401 or 403 with
 * Hugging Face's own words and says `false`.
 */
export const admitsGated = (
  token: string | undefined,
  repo: GatedRepo,
  request: IncomingMessage,
  response: ServerResponse,
): boolean => {
  if (token === undefined || request.headers.authorization !== `Bearer ${token}`) {
    response
      .writeHead(401, {
        'x-error-message': `Access to model ${repo.id} is restricted: you must be authenticated`,
      })
      .end();
    return false;
  }
  if (repo.denies !== undefined) {
    response.writeHead(403, { 'x-error-message': repo.denies }).end();
    return false;
  }
  return true;
};
