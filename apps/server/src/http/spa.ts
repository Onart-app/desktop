import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

import { AppError, PRODUCT_NAME, SPA_CLIENT_NAME } from '@onart/contracts';
import { generateCookie } from 'hono/cookie';

import { errorResponse } from './errors.ts';

import type { Hono } from 'hono';

/** Where the SPA lives: its routes are `/app/*`, its build is `apps/web/dist`. */
const SPA_PREFIX = '/app';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/**
 * The cookie the SPA's page gets with its `index.html` (value {@link SPA_CLIENT_NAME}): the mark its `<img>` loads carry where
 * they cannot carry the client header and the browser sends no `Sec-Fetch-Site` (plain http to a LAN address, the phone).
 * httpOnly and SameSite=Strict; it can be forged like the header, which fits the same threat model.
 */
export const SPA_CLIENT_COOKIE = 'onart_client';

/** How long the SPA's mark lives: a year, renewed at each load of the page. */
const SPA_CLIENT_COOKIE_SEC = 365 * 24 * 60 * 60;

/** Files under `assets/` carry a content hash in their name, so a browser may keep them forever. */
const HASHED = 'public, max-age=31536000, immutable';
/** Everything else (`index.html` first of all) is revalidated, so a new build shows at once. */
const REVALIDATE = 'no-cache';

/**
 * The Content-Security-Policy of the SPA's HTML. The build is one module script, the small
 * classic script that sets the device's theme before the first paint (`/app/look-boot.js`, a file too) and
 * one extracted stylesheet under `/app/assets/`, fonts and icons are files too, the page talks only to its
 * own origin (`fetch`, SSE) and frames come as `blob:`/`data:` pictures. No `'unsafe-inline'` anywhere: Vue's
 * `:style` bindings set `el.style.*`/`cssText` (the CSSOM, which CSP does not block), and no template carries
 * a static `style="..."` attribute (that, set through `innerHTML`, would be blocked).
 */
export const SPA_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

/** The answer when `apps/web/dist` has not been built: how to build it. Styled by the browser only: an inline style would break the CSP. */
const NOT_BUILT = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark">
<title>${PRODUCT_NAME}: the SPA is not built</title></head>
<body>
<h1>The SPA is not built</h1>
<p>Build it once with <code>pnpm --filter @onart/web build</code>,
then reload. For development run <code>pnpm --filter @onart/web dev</code> (port 9242).</p>
</body></html>
`;

/**
 * The interface this server started with, whole in memory: its files by their path under `/app` (`/index.html`,
 * `/assets/index-<hash>.js`) and its build id. A later build on disk changes nothing in it (an interface never runs on a
 * server older than itself).
 */
export interface Pin {
  readonly files: ReadonlyMap<string, Buffer>;
  readonly build: string;
}

/** What `index.html` names under `/app/assets/`: every such file must be in the pin, or the build was caught half written. */
const ASSET_REFERENCE = /(?:src|href)="\/app(\/assets\/[^"?#]+)"/g;

/** How a whole `index.html` ends: its document is closed, so a file cut off while being written is not taken for a page. */
const DOCUMENT_END = /<\/html>\s*$/i;

/** The id of a build: the stamp Vite wrote into `build.json` (the one the page is built as); undefined while that file is missing, cut off or stampless. */
const buildIdOf = (files: ReadonlyMap<string, Buffer>): string | undefined => {
  try {
    const stamp: unknown = (
      JSON.parse(files.get('/build.json')?.toString('utf8') ?? '') as { stamp?: unknown }
    ).stamp;
    return typeof stamp === 'string' && stamp !== '' ? stamp : undefined;
  } catch {
    // no `build.json` yet, or one cut off: the build is not whole, so it has no id
    return undefined;
  }
};

/**
 * Reads `root` whole. Undefined while there is no whole build to pin: the folder is missing, `build.json` is missing or does not
 * parse, `index.html` is missing or does not close its document, a file the page names is missing (a build still being written),
 * or a file cannot be read.
 */
const loadPin = (root: string): Pin | undefined => {
  try {
    const entries = readdirSync(root, { recursive: true, withFileTypes: true });
    const files = new Map<string, Buffer>();
    for (const entry of entries) {
      if (entry.isFile()) {
        const path = join(entry.parentPath, entry.name);
        files.set(`/${relative(root, path).replaceAll('\\', '/')}`, readFileSync(path));
      }
    }
    const build = buildIdOf(files);
    const html = files.get('/index.html')?.toString('utf8');
    if (build === undefined || html === undefined || !DOCUMENT_END.test(html)) {
      return undefined;
    }
    for (const [, asset] of html.matchAll(ASSET_REFERENCE)) {
      if (asset !== undefined && !files.has(asset)) {
        return undefined;
      }
    }
    return { files, build };
  } catch {
    return undefined;
  }
};

/** The SPA this server pinned at its start: what `mountSpa` serves and `/health` names. */
export interface SpaPin {
  /** The pinned build's id; undefined while no build has been found to pin. */
  build(): string | undefined;
  /** The pinned files, for `mountSpa`; undefined while no build has been found to pin. */
  current(): Pin | undefined;
}

/**
 * Pins the build in `dist`: reads it whole now, at the server's start, and keeps it for the server's life, so a
 * build written to `dist` later (a land rebuilds it) changes nothing until the server restarts. With no build at the start there
 * is nothing to pin: the next request looks again, and the first complete build found is the one that stays.
 */
export const pinSpa = (dist: string): SpaPin => {
  const root = resolve(dist);
  // read synchronously: the build is a few MB, and the pin must be taken before the server answers anything
  let pinned = loadPin(root);
  const current = (): Pin | undefined => {
    pinned ??= loadPin(root);
    return pinned;
  };
  return { current, build: () => current()?.build };
};

const send = (
  body: Buffer | string,
  contentType: string,
  cacheControl: string,
  status = 200,
): Response =>
  new Response(body, {
    status,
    headers: {
      'content-type': contentType,
      'cache-control': cacheControl,
      // Only a document is governed by a policy; a script or a stylesheet takes its page's.
      ...(contentType.startsWith('text/html') ? { 'content-security-policy': SPA_CSP } : {}),
    },
  });

/** The SPA's page, with the cookie that marks its later `<img>` loads as the user's ({@link SPA_CLIENT_COOKIE}). */
const sendIndex = (index: Buffer): Response => {
  const page = send(index, CONTENT_TYPES['.html'] ?? '', REVALIDATE);
  page.headers.append(
    'set-cookie',
    generateCookie(SPA_CLIENT_COOKIE, SPA_CLIENT_NAME, {
      httpOnly: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: SPA_CLIENT_COOKIE_SEC,
    }),
  );
  return page;
};

/**
 * Serves the pinned SPA build ({@link pinSpa}) under `/app/`: a file by its path
 * (only a file of the build), `index.html` for any other path without an extension (client
 * routes; it sets {@link SPA_CLIENT_COOKIE}), 404 for a missing asset, and a short "how to build" page (503) while there is no build.
 * `GET` only, so the client-header guard lets it through like `/health`.
 */
export const mountSpa = (app: Hono, spa: SpaPin): void => {
  const handle = (path: string): Response => {
    const pin = spa.current();
    const index = pin?.files.get('/index.html');
    if (pin === undefined || index === undefined) {
      return send(NOT_BUILT, CONTENT_TYPES['.html'] ?? '', REVALIDATE, 503);
    }
    // `path` comes from the request: it only ever picks a key of the pinned map, so `..` leads nowhere.
    const bytes = path === '/' ? undefined : pin.files.get(path);
    if (bytes !== undefined) {
      const hashed = path.startsWith('/assets/');
      return send(
        bytes,
        CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
        hashed ? HASHED : REVALIDATE,
      );
    }
    if (extname(path) !== '') {
      return errorResponse(new AppError('NOT_FOUND', `Nothing at GET ${SPA_PREFIX}${path}`));
    }
    return sendIndex(index);
  };
  app.get(SPA_PREFIX, (c) => c.redirect(`${SPA_PREFIX}/`));
  app.get(`${SPA_PREFIX}/*`, (c) => handle(c.req.path.slice(SPA_PREFIX.length)));
};
