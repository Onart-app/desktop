import { z } from 'zod';

import { TimestampSchema } from './ids.ts';

// HTTPS for other devices: the studio makes its own root and a certificate for its addresses, serves https on a
// port of its own while access from other devices is on, and a check page measures what a phone's browser allows.

/** The port of the https listener for other devices (`ports.https` overrides it); only open while `network.lan` is on. */
export const DEFAULT_HTTPS_PORT = 9244;

/** The root certificate other devices install (PEM, public; its key never leaves the studio's data folder). */
export const CA_CERT_PATH = '/ca.crt';

/** The page a phone opens to measure what its browser allows over https (GET), and where it posts the numbers (POST). */
export const HTTPS_CHECK_PATH = '/check';

/** The check page's service worker: registering it is one of the measurements. */
export const HTTPS_CHECK_WORKER_PATH = `${HTTPS_CHECK_PATH}/sw.js`;

/** How many check runs the studio keeps, newest first. */
export const HTTPS_CHECK_LIMIT = 20;

/** What a browser API answered: it worked, it refused (permission, policy, a certificate error) or it is not there at all. */
export const API_ANSWERS = ['ok', 'refused', 'absent'] as const;
/** What a browser API answered. */
export const ApiAnswerSchema = z.enum(API_ANSWERS);
/** What a browser API answered. */
export type ApiAnswer = z.infer<typeof ApiAnswerSchema>;

/**
 * What the check page measured on the device and posts (`POST /check`): the numbers the check page's notes list.
 * `sawWarning` is the person's own word (a page cannot see a certificate warning): whether the browser warned before the page
 * opened; absent until they tap.
 */
export const HttpsCheckReportSchema = z.strictObject({
  protocol: z.enum(['http:', 'https:']),
  /** The host the device typed (an address or `onart.local`): proves the leaf names it. */
  host: z.string().max(100),
  isSecureContext: z.boolean(),
  clipboardWrite: ApiAnswerSchema,
  clipboardRead: ApiAnswerSchema,
  serviceWorker: ApiAnswerSchema,
  /** `beforeinstallprompt` arrived while the page was open. */
  installPrompt: z.boolean(),
  /** A `Secure` cookie could be set (read back by the page). */
  cookieStored: z.boolean(),
  userAgent: z.string().max(300),
  sawWarning: z.boolean().optional(),
});
/** What the check page measured on the device. */
export type HttpsCheckReport = z.infer<typeof HttpsCheckReportSchema>;

/** One check run as the studio keeps it: the report, when it came, from which address, and whether the `Secure` cookie came back. */
export const HttpsCheckEntrySchema = HttpsCheckReportSchema.extend({
  at: TimestampSchema,
  /** The device's address, as the studio saw the connection. */
  from: z.string(),
  /** The `Secure` cookie the page set arrived with the post (known by the studio alone). */
  cookieSentBack: z.boolean(),
});
/** One check run as the studio keeps it. */
export type HttpsCheckEntry = z.infer<typeof HttpsCheckEntrySchema>;

/** The studio's root as a person compares it: the SHA-256 of its DER, hex pairs joined by colons, upper case. */
export const FingerprintSchema = z.string().regex(/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/);

/**
 * Why the https door could not open while access is on: its port is held by another process (`busy`, with the port), or the
 * certificate could not be made or its key's rights could not be set (`failed`). No other device is served then.
 */
export const HttpsProblemSchema = z.discriminatedUnion('reason', [
  z.strictObject({ reason: z.literal('busy'), port: z.int().min(1).max(65_535) }),
  z.strictObject({ reason: z.literal('failed') }),
]);
/** Why the https door could not open. */
export type HttpsProblem = z.infer<typeof HttpsProblemSchema>;

/**
 * `https.status`: where https for other devices stands. `on` is whether the https listener is open now (it follows
 * `network.lan`); `problem` says why it is not while access is on and it could not open; `urls` are the check page's
 * addresses on this PC's addresses (and the name) while it is open; `root` is
 * the root other devices install (absent until it was first needed); `checks` are the check runs, newest first. Never a key.
 */
export const HttpsStatusSchema = z.object({
  on: z.boolean(),
  port: z.number().int().nullable(),
  problem: HttpsProblemSchema.nullable(),
  urls: z.array(z.string()),
  root: z
    .object({
      fingerprint: FingerprintSchema,
      notAfter: TimestampSchema,
    })
    .nullable(),
  checks: z.array(HttpsCheckEntrySchema),
});
/** Where https for other devices stands. */
export type HttpsStatus = z.infer<typeof HttpsStatusSchema>;
