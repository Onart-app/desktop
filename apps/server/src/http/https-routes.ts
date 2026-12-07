import { randomBytes } from 'node:crypto';

import {
  AppError,
  CA_CERT_PATH,
  HTTPS_CHECK_PATH,
  HTTPS_CHECK_WORKER_PATH,
  HttpsCheckReportSchema,
} from '@onart/contracts';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';

import { bareAddress } from './access-gate.ts';
import { errorResponse } from './errors.ts';
import {
  CHECK_COOKIE,
  CHECK_WORKER_SCRIPT,
  checkLanguage,
  checkPage,
  checkPolicy,
} from './https-check-page.ts';
import { peerOf } from './remote-guard.ts';

import type { HttpsChecks, TlsIdentity } from '@onart/core';
import type { Hono } from 'hono';
import type { Logger } from 'pino';

/** What the https routes need. */
export interface HttpsRoutesDeps {
  /** The root: made on the first need, which is the first request for it. */
  identity: Pick<TlsIdentity, 'root'>;
  /** Where a device's check run is kept. */
  checks: Pick<HttpsChecks, 'record'>;
  log: Logger;
}

/** The most bytes a check run's body may have. */
const CHECK_BODY_MAX = 4096;

/**
 * The routes of https for other devices: `GET /ca.crt` (the root, public, as a file a phone installs), `GET /check`
 * (the page that measures what the device's browser allows, with the root's fingerprint), its service worker, and
 * `POST /check` (the page's numbers, kept by the studio and logged). The reads are open to a device without the password
 * (`isOpenPath`): they hold nothing but public facts. The post goes through the password gate like any write. Nothing here
 * ever touches the root's key: the identity gives out the certificate only.
 */
export const mountHttps = (app: Hono, { identity, checks, log }: HttpsRoutesDeps): void => {
  app.get(CA_CERT_PATH, async (c) => {
    const { certPem } = await identity.root();
    return c.body(certPem, 200, {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="onart-root.crt"',
      'Cache-Control': 'no-store',
    });
  });

  app.get(HTTPS_CHECK_PATH, async (c) => {
    const { fingerprint } = await identity.root();
    const nonce = randomBytes(16).toString('base64');
    const language = checkLanguage(c.req.header('accept-language'));
    return c.html(checkPage(fingerprint, nonce, language), 200, {
      'Content-Security-Policy': checkPolicy(nonce),
      'Cache-Control': 'no-store',
      Vary: 'Accept-Language',
    });
  });

  app.get(HTTPS_CHECK_WORKER_PATH, (c) =>
    c.body(CHECK_WORKER_SCRIPT, 200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    }),
  );

  app.post(
    HTTPS_CHECK_PATH,
    bodyLimit({
      maxSize: CHECK_BODY_MAX,
      onError: () => errorResponse(new AppError('INVALID_INPUT', 'The request is too large')),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = JSON.parse(await c.req.text());
      } catch {
        return errorResponse(new AppError('INVALID_INPUT', 'The body is not JSON'));
      }
      const report = HttpsCheckReportSchema.safeParse(body);
      if (!report.success) {
        return errorResponse(new AppError('INVALID_INPUT', 'The body is not a check run'));
      }
      const from = bareAddress(peerOf(c.env) ?? 'unknown');
      const entry = checks.record(report.data, from, getCookie(c, CHECK_COOKIE) === '1');
      log.info({ check: entry }, 'https check posted');
      return c.json({ ok: true });
    },
  );
};
