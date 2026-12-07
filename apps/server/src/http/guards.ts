import { AppError, CLIENT_HEADER, RPC_PREFIX } from '@onart/contracts';

import { errorResponse } from './errors.ts';

import type { MiddlewareHandler } from 'hono';
import type { Logger } from 'pino';

/**
 * The hosts the studio answers: itself on its port (`127.0.0.1`, `localhost`), this PC's own IPv4
 * addresses on that port (the phone opens `http://<ip>:<port>`), the mDNS names the studio holds (`onart.local`)
 * and the configured extra names. A name is never guessed from an address: only the addresses the PC has count, so a page
 * that rebinds its own name to this PC is still refused.
 */
export const allowedHosts = (
  port: number,
  extra: readonly string[],
  own: readonly string[] = [],
  names: readonly string[] = [],
): ReadonlySet<string> =>
  new Set([
    `127.0.0.1:${String(port)}`,
    `localhost:${String(port)}`,
    ...own.map((address) => `${address}:${String(port)}`),
    ...names.map((name) => `${name.toLowerCase()}:${String(port)}`),
    ...extra,
  ]);

/**
 * The hosts the https door answers while it is open on `port`: this PC's own addresses and the mDNS names it holds, never
 * loopback (this PC's own window stays on http). None while the door is shut (`port` undefined).
 */
export const httpsHosts = (
  port: number | undefined,
  own: readonly string[],
  names: readonly string[],
): readonly string[] =>
  port === undefined
    ? []
    : [...own, ...names.map((name) => name.toLowerCase())].map((host) => `${host}:${String(port)}`);

/**
 * DNS-rebinding guard: a request whose `Host` is not in `allowed` is refused before
 * any route runs, including `/health`. `allowed` is read at each request, so a host added by
 * `settings.set` is answered at once. On a miss `recheck` (when given) builds the set
 * once more from fresh data — the PC's addresses change when Wi-Fi comes up or DHCP renews —
 * before the request is refused.
 */
export const hostGuard =
  (
    allowed: () => ReadonlySet<string>,
    log: Logger,
    recheck?: () => ReadonlySet<string>,
  ): MiddlewareHandler =>
  async (c, next) => {
    const host = (c.req.header('host') ?? '').toLowerCase();
    if (!allowed().has(host) && !(recheck?.().has(host) ?? false)) {
      log.warn({ host, path: c.req.path }, 'refused: Host not allowed');
      return errorResponse(
        new AppError(
          'INVALID_INPUT',
          `Host "${host}" is not allowed; use 127.0.0.1, this PC's own address or add it to allowedHosts in config.json`,
        ),
      );
    }
    await next();
  };

const inApi = (path: string): boolean =>
  [RPC_PREFIX, '/api'].some((root) => path === root || path.startsWith(`${root}/`));

/**
 * Forged-request guard: every `/rpc/*` and `/api/*` request, and every request
 * that is not a GET or HEAD, needs `x-onart-client`. A web page cannot set that header
 * cross-origin without a CORS preflight, and the studio answers no CORS. Exempt: `GET`
 * of `/health`, the SPA's files and `/files/<id>` (an `<img>` cannot set headers).
 */
export const clientHeaderGuard =
  (log: Logger): MiddlewareHandler =>
  async (c, next) => {
    const { method, path } = c.req;
    const needed = inApi(path) || (method !== 'GET' && method !== 'HEAD');
    if (needed && (c.req.header(CLIENT_HEADER) ?? '') === '') {
      log.warn({ method, path }, `refused: no ${CLIENT_HEADER} header`);
      return errorResponse(
        new AppError('INVALID_INPUT', `${method} ${path} needs the ${CLIENT_HEADER} header`),
      );
    }
    await next();
  };
