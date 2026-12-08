import {
  AppError,
  IMPORT_BODY_SLACK_BYTES,
  hiddenFromAgents,
  isUserClient,
  MAX_CALL_BYTES,
  REPORT_DOWNLOAD_PATH,
  RPC_PREFIX,
  SPA_CLIENT_NAME,
} from '@onart/contracts';
import { systemClock } from '@onart/infra';
import { BodyLimitPlugin, RPCHandler } from '@orpc/server/fetch';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';

import { firstHiddenId } from '../anonymous-scope.ts';
import { tooLargeBody, toContractError } from '../rpc/errors.ts';
import { errorResponse, logRouteError, toAppError } from './errors.ts';
import { accessGate, mountAccess, streamGuard } from './access-gate.ts';
import { agentGuard } from './agent-guard.ts';
import { agentLog } from './agent-log.ts';
import { assetFileHandler } from './asset-file.ts';
import { frameFileHandler } from './frame-file.ts';
import { clientHeaderGuard, hostGuard } from './guards.ts';
import { hubImageHandler } from './hub-image.ts';
import { materialGlyphHandler } from './material-glyph.ts';
import { hubOwnerPictureHandler } from './hub-owner-picture.ts';
import { mountHttps } from './https-routes.ts';
import { jobPreviewHandler } from './job-preview.ts';
import { reportFileHandler } from './report-file.ts';
import { callerOf, peerOf, remoteGuard } from './remote-guard.ts';
import { scopeGuard } from './scope-guard.ts';
import { mountSpa, pinSpa, SPA_CLIENT_COOKIE } from './spa.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';
import type { ReportRoutes } from '../report.ts';
import type { StudioRouter } from '../rpc/router.ts';
import type { SessionLogs } from '../session-logs.ts';
import type { AccessGateDeps } from './access-gate.ts';
import type { HttpsRoutesDeps } from './https-routes.ts';
import type { apiContract, Health, MaintenanceStatus, RemoteRights } from '@onart/contracts';
import type { MiddlewareHandler } from 'hono';
import type {
  ExportFrame,
  FrameBytes,
  GetAsset,
  GetFrame,
  GetPreview,
  HubImageUseCase,
  MaterialIcons,
  LivePreviews,
  RecordAgentCall,
} from '@onart/core';
import type { Logger } from 'pino';

/** The fetch-metadata header a browser adds by itself (a page cannot set it): `same-origin` for the SPA's own requests. */
const SEC_FETCH_SITE_HEADER = 'sec-fetch-site';

/** The most bytes an RPC request body may have: a call's files (one of the largest import size fits) and the framing around them. */
const MAX_IMPORT_BODY = MAX_CALL_BYTES + IMPORT_BODY_SLACK_BYTES;

/** The router of the anonymous session's own procedures (`anonymous.start | status | end`). */
const ANONYMOUS_ROUTER: keyof typeof apiContract = 'anonymous';

/** The guards that refuse a procedure to a caller: another device, then an agent's door. */
const guards = (
  log: Logger,
  scope: Pick<AnonymousScope, 'hidden' | 'standIn'> | undefined,
  maintenance: HttpAppDeps['maintenance'],
  rights: HttpAppDeps['rights'],
) => [
  remoteGuard(log, rights, scope),
  agentGuard(log, maintenance),
  ...(scope === undefined ? [] : [scopeGuard(scope)]),
];

/**
 * Keeps the files and live previews of the anonymous session from every caller but the user's: one of the user's clients by
 * its `x-onart-client` header, or a request with no header that is the SPA's own `<img>` (which cannot carry the header):
 * the browser marks it `Sec-Fetch-Site: same-origin` on https or loopback, and it carries the page's
 * {@link SPA_CLIENT_COOKIE} everywhere, plain http to a LAN address (the phone) included, where browsers send no fetch
 * metadata. A request with no header and neither mark is an agent's (`curl`, a script): a session id in its path is
 * answered as one that never existed, by the same route asked again (`again`) with its stand-in, the agent's own id written back
 * into the answer. The user's answer of a session id carries `Cache-Control: no-store`: no browser keeps a copy.
 */
const sealed =
  (
    scope: Pick<AnonymousScope, 'hidden' | 'standIn'> | undefined,
    again: (request: Request, env: unknown) => Response | Promise<Response>,
  ): MiddlewareHandler =>
  async (c, next) => {
    const { client } = callerOf(c.req, peerOf(c.env));
    const lead =
      client === undefined
        ? c.req.header(SEC_FETCH_SITE_HEADER) === 'same-origin' ||
          getCookie(c, SPA_CLIENT_COOKIE) === SPA_CLIENT_NAME
        : isUserClient(client);
    const id = c.req.param('id') ?? '';
    const session = scope?.hidden(id) === true;
    if (scope !== undefined && session && !lead) {
      return asUnknown(c.req.raw, id, scope.standIn(id), (request) => again(request, c.env));
    }
    await next();
    if (session) {
      c.res.headers.set('Cache-Control', 'no-store');
    }
    return undefined;
  };

/**
 * The answer of `request` (a `/<route>/<id>…` path) with `made` in the place of `id`, `id` written back wherever the answer's
 * text names `made`: what the route answers a value that never existed.
 */
const asUnknown = async (
  request: Request,
  id: string,
  made: string,
  ask: (request: Request) => Response | Promise<Response>,
): Promise<Response> => {
  const url = new URL(request.url);
  const segments = url.pathname.split('/');
  segments[2] = encodeURIComponent(made);
  url.pathname = segments.join('/');
  // a GET or HEAD: no body to carry
  const answer = await ask(new Request(url, { method: request.method, headers: request.headers }));
  if (answer.body === null || !(answer.headers.get('content-type') ?? '').includes('json')) {
    return answer;
  }
  const inJson = (text: string): string => JSON.stringify(text).slice(1, -1);
  const text = (await answer.text()).replaceAll(inJson(made), inJson(id));
  const headers = new Headers(answer.headers);
  headers.delete('content-length');
  return new Response(text, { status: answer.status, headers });
};

/** What the HTTP layer needs from the composition root. */
export interface HttpAppDeps {
  router: StudioRouter;
  health: () => Health;
  /** The exact `Host` values to answer (see `allowedHosts`), read at each request: they are live. */
  hosts: () => ReadonlySet<string>;
  /** The same set built after re-reading the PC's addresses: tried once before a Host is refused. */
  recheckHosts?: () => ReadonlySet<string>;
  /** `frames.get`: `GET /files/<id>` finds the frame's file through it. */
  getFrame: GetFrame;
  /** `GET /assets/<id>`: finds an imported picture's row (a mask of a reloaded draft, an uploaded circle). */
  getAsset: GetAsset;
  /** `GET /files/<id>?w=<size>`: the cached WebP preview of a frame. */
  getPreview: GetPreview;
  /** `GET /files/<id>?format=<png|jpeg|webp>`: the frame saved in a format. */
  exportFrame: ExportFrame;
  /** The one reader of stored pictures: `GET /files/<id>` and `GET /assets/<id>` open a sealed session picture from its container. */
  frameBytes: FrameBytes;
  /** `GET /jobs/<id>/preview`: the live preview of a running job, kept in memory. */
  livePreviews: Pick<LivePreviews, 'get'>;
  /** `GET /hub/images/<key>`: a Hugging Face LoRA picture, the original or a `?w=` WebP preview; `null` for an unregistered key. */
  hubImage: HubImageUseCase;
  /** `GET /report/<id>`: the support report another device asked for, handed over once. Absent: the route is not served (a test of the bare HTTP layer). */
  findReport?: ReportRoutes['reportDownload'] | undefined;
  /** `GET /looks/material/<name>.svg`: a Material Symbols drawing, fetched once from Google and kept. Absent: the route is not served (a test of the bare HTTP layer). */
  material?: Pick<MaterialIcons, 'glyph'> | undefined;
  /** What an agent may not reach: its calls naming the anonymous session run on stand-ins and answer as unknown values. Absent: nothing is hidden (a test of the bare HTTP layer). */
  scope?: Pick<AnonymousScope, 'hidden' | 'standIn'> | undefined;
  /** Where a failed call naming the anonymous session is logged; absent: in the studio's log. */
  sessionLogs?: SessionLogs | undefined;
  /** The agents' call log: one row per agent call, written after each procedure answers. Absent: nothing is logged. */
  recordAgentCall?: RecordAgentCall | undefined;
  /** The user's «Обслуговування» now, read at each call: an agent's submits are refused while it is not null. Absent: never on. */
  maintenance?: (() => MaintenanceStatus | null) | undefined;
  /** What other devices may do now (the user's five rights), read at each call so a switch acts at once. Absent: the defaults. */
  rights?: (() => RemoteRights) | undefined;
  /** The SPA build (`apps/web/dist`) served under `/app/`: pinned in memory when the app is made, so a later build on disk shows only after a restart. */
  webDist: string;
  /** The password gate for other devices: off while `passwordHash()` is undefined. Absent: no gate (a test of the bare HTTP layer). */
  access?: AccessGateDeps;
  /** The root and the check page of https for other devices. Absent: those routes are not served (a test of the bare HTTP layer). */
  https?: HttpsRoutesDeps;
  log: Logger;
}

/** What the oRPC handler needs: the router, the guards' scope, the call log and the logger. */
type RpcDeps = Pick<
  HttpAppDeps,
  'router' | 'recordAgentCall' | 'scope' | 'maintenance' | 'rights' | 'sessionLogs' | 'log'
>;

/** The oRPC handler: the body cap, the error mapping, the call log and the guards. */
const rpcHandler = ({
  router,
  log,
  recordAgentCall,
  scope,
  maintenance,
  rights,
  sessionLogs,
}: RpcDeps): RPCHandler<object> => {
  /**
   * The log of a call: the session's own when its input names an id of the anonymous session, or when it is one
   * of `anonymous.*` (which name none: their failures are the session's, its purge's included).
   */
  const logOf = (input: unknown, path: readonly string[]): Logger => {
    if (sessionLogs === undefined || scope === undefined) {
      return log;
    }
    return path[0] === ANONYMOUS_ROUTER
      ? sessionLogs.ofSession(log)
      : sessionLogs.of(log, firstHiddenId(input, scope));
  };
  return new RPCHandler(router, {
    // Uploads (`frames.import`, `assets.upload`) are multipart bodies: a body over the cap is cut off while it is read.
    plugins: [new BodyLimitPlugin({ maxBodySize: MAX_IMPORT_BODY })],
    // The cap is hit while the input is decoded, before `clientInterceptors` run, so it is mapped here.
    interceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (error) {
          throw tooLargeBody(error) ?? error;
        }
      },
    ],
    clientInterceptors: [
      async (options) => {
        try {
          return await options.next();
        } catch (error) {
          throw toContractError(error, logOf(options.input, options.path));
        }
      },
      // The call log sees the guard's refusals and the procedures' errors as they are thrown, inside the mapper above.
      ...(recordAgentCall === undefined
        ? []
        : [agentLog({ record: recordAgentCall, clock: systemClock, log })]),
      ...guards(log, scope, maintenance, rights),
    ],
  });
};

/** The middleware of `/rpc/*`: hands a request to oRPC with its caller; a path the router does not have (or one hidden from this caller) goes on. */
const rpcRoute =
  (rpc: RPCHandler<object>, access: AccessGateDeps | undefined): MiddlewareHandler =>
  async (c, next) => {
    const caller = callerOf(c.req, peerOf(c.env));
    // the anonymous session's procedures are the user's alone: for any other caller the path is one the router does not have
    const procedure = c.req.path.slice(RPC_PREFIX.length + 1).replaceAll('/', '.');
    if (!isUserClient(caller.client) && hiddenFromAgents(procedure)) {
      await next();
      return;
    }
    const { matched, response } = await rpc.handle(c.req.raw, {
      prefix: RPC_PREFIX,
      context: { ...caller, stillAllowed: streamGuard(c, access) },
    });
    if (matched) {
      return c.newResponse(response.body, response);
    }
    await next();
  };

/** Logs each request at debug level (method, path, status, time, a tailnet user) to the log `logOfPath` names for its path. */
const requestLog =
  (logOfPath: (path: string) => Logger): MiddlewareHandler =>
  async (c, next) => {
    const started = performance.now();
    await next();
    const ms = Math.round(performance.now() - started);
    const { user } = callerOf(c.req, peerOf(c.env));
    logOfPath(c.req.path).debug(
      { method: c.req.method, path: c.req.path, status: c.res.status, ms, user },
      'request',
    );
  };

/**
 * The studio's HTTP surface: the guards first (the Host check, the password gate for other devices, the client header), then `GET /health`,
 * oRPC under `/rpc` (a request from another device is refused the PC-only procedures), `/` redirecting to the SPA under `/app/`, `GET /files/<id>`, `GET /jobs/<id>/preview`, `GET /hub/images/<key>` and JSON
 * `AppError` answers for 404s and failures. No CORS middleware, on purpose.
 */
export const createHttpApp = ({
  router,
  health,
  hosts,
  recheckHosts,
  getFrame,
  getAsset,
  getPreview,
  exportFrame,
  frameBytes,
  livePreviews,
  hubImage,
  material,
  findReport,
  scope,
  sessionLogs,
  recordAgentCall,
  maintenance,
  rights,
  webDist,
  access,
  https,
  log,
}: HttpAppDeps): Hono => {
  const rpc = rpcHandler({ router, log, recordAgentCall, scope, maintenance, rights, sessionLogs });
  const app = new Hono();
  // the interface this server started with: read once now, served and named in `/health` until the server stops
  const spa = pinSpa(webDist);
  /** The log of a request: the session's own when its path names an id of the anonymous session (`/files/<id>`). */
  const logOfPath = (path: string): Logger =>
    sessionLogs === undefined || scope === undefined
      ? log
      : sessionLogs.of(log, firstHiddenId(path.split('/'), scope));

  app.use(requestLog(logOfPath));
  app.use(hostGuard(hosts, log, recheckHosts));
  app.use(accessGate(access));
  app.use(clientHeaderGuard(log));

  app.get('/health', (c) => c.json({ ...health(), web: spa.build() }));
  mountAccess(app, access);
  if (https !== undefined) {
    mountHttps(app, https);
  }
  app.use(`${RPC_PREFIX}/*`, rpcRoute(rpc, access));
  const again = (request: Request, env: unknown) => app.fetch(request, env);
  app.use('/files/:id', sealed(scope, again));
  app.use('/assets/:id', sealed(scope, again));
  app.use('/jobs/:id/preview', sealed(scope, again));
  app.get(
    '/files/:id',
    frameFileHandler({ getFrame, getPreview, exportFrame, frameBytes, log, sessionLogs }),
  );
  app.get('/assets/:id', assetFileHandler({ getAsset, frameBytes }));
  app.get('/jobs/:id/preview', jobPreviewHandler(livePreviews));
  app.get('/hub/images/:key', hubImageHandler(hubImage, log));
  app.get('/hub/owners/:name/picture', hubOwnerPictureHandler(hubImage, log));
  if (material !== undefined) {
    app.get('/looks/material/:file', materialGlyphHandler(material, log));
  }
  if (findReport !== undefined) {
    app.get(`${REPORT_DOWNLOAD_PATH}/:id`, reportFileHandler({ find: findReport, rights }));
  }
  app.get('/', (c) => c.redirect('/app/'));
  mountSpa(app, spa);

  app.notFound((c) =>
    errorResponse(new AppError('NOT_FOUND', `Nothing at ${c.req.method} ${c.req.path}`)),
  );
  app.onError((error, c) => {
    logRouteError(logOfPath(c.req.path), error);
    return errorResponse(toAppError(error));
  });
  return app;
};
