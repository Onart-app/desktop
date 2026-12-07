import {
  ACCESS_STATUS_PATH,
  ACCESS_UNLOCK_PATH,
  AppError,
  CA_CERT_PATH,
  DEVICE_COOKIE,
  DEVICE_SESSION_DAYS,
  HTTPS_CHECK_PATH,
  HTTPS_CHECK_WORKER_PATH,
  isLoopbackHost,
  PASSWORD_REQUIRED_REASON,
  UnlockInputSchema,
} from '@onart/contracts';
import { bodyLimit } from 'hono/body-limit';
import { getCookie, setCookie } from 'hono/cookie';
import { parse } from 'hono/utils/cookie';

import { fingerprintOf, newDeviceToken, verifyPassword } from '../access-password.ts';
import { errorResponse, refusalResponse } from './errors.ts';
import { isLoopbackPeer, peerOf } from './remote-guard.ts';

import type { DeviceSessions } from '../device-sessions.ts';
import type { UnlockLimiter } from '../unlock-limit.ts';
import type { AccessStatus, UnlockRefusal, UnlockResult } from '@onart/contracts';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { Logger } from 'pino';

/** What the gate reads and uses. */
export interface AccessGateDeps {
  /** The hash devices are held to now (the stored one while the switch is on; `guardingHash`), read at each request (a live setting); `undefined`: the password is off. */
  passwordHash: () => string | undefined;
  /** This PC's own IPv4 addresses as last enumerated. */
  ownAddresses: () => readonly string[];
  /** The same list enumerated again: tried once before a peer is taken for another device. */
  refreshAddresses: () => readonly string[];
  /** The devices the password let in. */
  sessions: DeviceSessions;
  /** The tries a client gets at the unlock call. */
  limiter: UnlockLimiter;
  log: Logger;
}

/** The most bytes the unlock call's body may have: a password is at most 128 characters. */
const UNLOCK_BODY_MAX = 2048;

/** The peer without the IPv4-mapped IPv6 prefix, so `::ffff:192.168.1.5` is `192.168.1.5`. */
export const bareAddress = (peer: string): string => peer.replace(/^::ffff:/i, '');

/**
 * Whether a request is the PC itself and never asked for the password: the connection comes from this PC
 * (a loopback address, or one of the PC's own network addresses — a browser opened at the PC's own address) and nothing says
 * it was passed on by a proxy. A loopback peer whose `Host` is not loopback is Tailscale Serve (or a tagged tailnet
 * device behind it), a request with a `Tailscale-User-Login` header was sent by a tailnet device, and a loopback peer
 * carrying `X-Forwarded-For`, `X-Forwarded-Host` or `Forwarded` was passed on by a proxy (a tagged device behind Serve can
 * write `Host: localhost`): all are other devices. The shell's window, a browser on the PC, `onart` and the MCP server are the PC.

 * @param own the PC's own addresses; `refresh` enumerates them again, tried once when `own` does not hold the peer
 */
export const isThePc = (request: {
  host: string;
  peer: string | undefined;
  tailscaleUser: string | undefined;
  /** Whether the request carries `X-Forwarded-For`, `X-Forwarded-Host` or `Forwarded`. */
  forwarded?: boolean;
  own: () => readonly string[];
  refresh?: () => readonly string[];
}): boolean => {
  if (request.tailscaleUser !== undefined && request.tailscaleUser !== '') {
    return false;
  }
  const { peer } = request;
  if (peer === undefined) {
    return false;
  }
  if (isLoopbackPeer(peer)) {
    return request.forwarded !== true && isLoopbackHost(request.host);
  }
  const bare = bareAddress(peer);
  return request.own().includes(bare) || (request.refresh?.().includes(bare) ?? false);
};

/** The headers a proxy adds when it passes a request on. */
const FORWARDING_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'forwarded'] as const;

/** The reads open without a session: `/health`, the front page that redirects into the SPA, and the status call. */
const OPEN_READS: ReadonlySet<string> = new Set([
  '/health',
  '/',
  ACCESS_STATUS_PATH,
  CA_CERT_PATH,
  HTTPS_CHECK_PATH,
  HTTPS_CHECK_WORKER_PATH,
]);

/** Whether `path` is the SPA's own folder (`/app/…`), nothing that climbs out of it. */
const inSpa = (path: string): boolean =>
  (path === '/app' || path.startsWith('/app/')) && !/(?:^|\/)(?:\.\.|%2e%2e)(?:\/|$)/i.test(path);

/**
 * Whether a request may pass without a session: the unlock call (`POST`), and `GET` / `HEAD` of `/health`, `/`, the status
 * call and the guard page's own files under `/app/`.
 */
export const isOpenPath = (method: string, path: string): boolean => {
  if (path === ACCESS_UNLOCK_PATH) {
    return method === 'POST';
  }
  return (method === 'GET' || method === 'HEAD') && (OPEN_READS.has(path) || inSpa(path));
};

type Door = 'off' | 'pc' | 'session' | 'locked';

/** What the gate reads of a request: its headers and the bindings that name the peer. */
interface Requested {
  readonly req: { header: (name: string) => string | undefined };
  readonly env: unknown;
}

const isPcRequest = (
  c: Requested,
  deps: Pick<AccessGateDeps, 'ownAddresses' | 'refreshAddresses'>,
): boolean =>
  isThePc({
    host: c.req.header('host') ?? '',
    peer: peerOf(c.env),
    tailscaleUser: c.req.header('tailscale-user-login')?.trim(),
    forwarded: FORWARDING_HEADERS.some((name) => c.req.header(name) !== undefined),
    own: deps.ownAddresses,
    refresh: deps.refreshAddresses,
  });

const doorOf = (c: Context, deps: AccessGateDeps): Door => {
  const hash = deps.passwordHash();
  if (hash === undefined) {
    return 'off';
  }
  if (isPcRequest(c, deps)) {
    return 'pc';
  }
  return deps.sessions.check(getCookie(c, DEVICE_COOKIE), fingerprintOf(hash))
    ? 'session'
    : 'locked';
};

/**
 * What an open event stream asks before each event it sends: whether the request that opened it may still be
 * served. The PC always may; any other device may while the password is off or its device cookie still holds a session
 * under the hash in force now — so a password set, changed or switched off ends the streams of the devices that were let in
 * before. With no `deps` (a bare HTTP layer) a stream is never cut.
 */
export const streamGuard = (c: Requested, deps: AccessGateDeps | undefined): (() => boolean) => {
  if (deps === undefined) {
    return () => true;
  }
  const pc = isPcRequest(c, deps);
  const token = parse(c.req.header('cookie') ?? '', DEVICE_COOKIE)[DEVICE_COOKIE];
  const opened = deps.passwordHash();
  return () => {
    const hash = deps.passwordHash();
    if (pc || (hash === opened && hash === undefined)) {
      return true;
    }
    return hash === opened && hash !== undefined && deps.sessions.check(token, fingerprintOf(hash));
  };
};

/** The refusal of every call that needs a session: `UNAUTHORIZED`. */
const lockedResponse = (path: string): Response =>
  refusalResponse(
    new AppError(
      'UNAUTHORIZED',
      'This studio asks for a password; open it in a browser and enter it first',
      { details: { reason: PASSWORD_REQUIRED_REASON } },
    ),
    path,
  );

/**
 * The password gate: while a password is set, a request that is not the PC itself and carries
 * no valid device session is refused `UNAUTHORIZED` (401) before any route runs — the API, the event stream, `/files/*`,
 * `/jobs/*`, `/hub/images/*` alike. Open without a session: the guard page's own files (`/app/*`, `/`), `/health` and the
 * two calls at `/access/*`. Switched off, it lets everything through as before. Runs after the Host check. With no `deps` (a bare HTTP layer
 * in a test) it is a pass-through.
 */
export const accessGate =
  (deps: AccessGateDeps | undefined): MiddlewareHandler =>
  async (c, next) => {
    if (deps === undefined || isOpenPath(c.req.method, c.req.path)) {
      await next();
      return;
    }
    if (doorOf(c, deps) !== 'locked') {
      await next();
      return;
    }
    deps.log.debug({ method: c.req.method, path: c.req.path }, 'refused: password required');
    return lockedResponse(c.req.path);
  };

/** The wait refusal and the wrong-password refusal of the unlock call. */
const unlockRefusal = (refusal: UnlockRefusal): Response => {
  const wait = refusal.reason === 'wait';
  const error = new AppError(
    'UNAUTHORIZED',
    wait ? 'Too many tries; wait before the next one' : 'Wrong password',
    { details: refusal },
  );
  const response = errorResponse(error);
  if (wait && refusal.retryAfterSec !== undefined) {
    response.headers.set('Retry-After', String(refusal.retryAfterSec));
  }
  return response;
};

/** Whole seconds to say for a wait of `ms`: never 0. */
const secondsOf = (ms: number): number => Math.max(1, Math.ceil(ms / 1000));

/**
 * The client a try is counted against: its address alone. Behind Tailscale Serve every device connects from loopback, so
 * only there the tailnet user (the header Serve sets itself) tells them apart; from any other address the header is the
 * client's own word and would hand out fresh tries (and a fresh in-flight slot) with every value.
 */
const clientKey = (c: Context): string => {
  const peer = peerOf(c.env);
  const user = isLoopbackPeer(peer) ? (c.req.header('tailscale-user-login')?.trim() ?? '') : '';
  return `${peer ?? 'unknown'}|${user}`;
};

/**
 * `GET /access/status` and `POST /access/unlock`. Status: `{ locked }` — whether THIS request is held at the
 * door, so the guard page knows if it is needed (never, on the PC). Unlock: the password in the body is checked against the
 * stored hash in constant time; a right one remembers the device (a random token, kept only as its hash) and sets it as an
 * httpOnly, SameSite=Strict cookie for `DEVICE_SESSION_DAYS`; a wrong one is `UNAUTHORIZED` `{ reason: 'wrong-password' }`;
 * after a few wrong ones the client address waits, longer each time (`{ reason: 'wait', retryAfterSec }`, a `Retry-After`
 * header) and a password given during the wait is not judged. One try per client at a time. The password is never logged.
 */
export const mountAccess = (app: Hono, deps: AccessGateDeps | undefined): void => {
  if (deps === undefined) {
    return;
  }
  const inFlight = new Set<string>();

  /** Judges one try: the body's password against `hash`; a right one remembers the device. */
  const tryPassword = async (c: Context, hash: string, key: string): Promise<Response> => {
    let body: unknown;
    try {
      body = JSON.parse(await c.req.text());
    } catch {
      return errorResponse(new AppError('INVALID_INPUT', 'The body is not JSON'));
    }
    const input = UnlockInputSchema.safeParse(body);
    if (!input.success) {
      return errorResponse(new AppError('INVALID_INPUT', 'The body needs a password'));
    }
    if (!(await verifyPassword(input.data.password, hash))) {
      const earned = deps.limiter.failed(key);
      deps.log.warn({ client: key }, 'refused: wrong device password');
      return unlockRefusal(
        earned > 0
          ? { reason: 'wait', retryAfterSec: secondsOf(earned) }
          : { reason: 'wrong-password' },
      );
    }
    deps.limiter.succeeded(key);
    const token = newDeviceToken();
    await deps.sessions.add(token, fingerprintOf(hash));
    setCookie(c, DEVICE_COOKIE, token, {
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: DEVICE_SESSION_DAYS * 24 * 60 * 60,
    });
    deps.log.info({ client: key }, 'a device entered the password');
    return c.json<UnlockResult>({ ok: true });
  };

  app.get(ACCESS_STATUS_PATH, (c) => {
    const status: AccessStatus = { locked: doorOf(c, deps) === 'locked' };
    return c.json(status, 200, { 'Cache-Control': 'no-store' });
  });

  app.post(
    ACCESS_UNLOCK_PATH,
    bodyLimit({
      maxSize: UNLOCK_BODY_MAX,
      onError: () => errorResponse(new AppError('INVALID_INPUT', 'The request is too large')),
    }),
    async (c) => {
      const hash = deps.passwordHash();
      if (hash === undefined) {
        // the password went off while the guard page was open: nothing to unlock, and nothing to remember
        return c.json<UnlockResult>({ ok: true });
      }
      const key = clientKey(c);
      const wait = deps.limiter.waitMs(key);
      if (wait > 0 || inFlight.has(key)) {
        return unlockRefusal({ reason: 'wait', retryAfterSec: secondsOf(wait) });
      }
      // one try per client at a time, taken before anything is awaited: parallel guesses cannot slip past the count
      inFlight.add(key);
      try {
        return await tryPassword(c, hash, key);
      } finally {
        inFlight.delete(key);
      }
    },
  );
};
