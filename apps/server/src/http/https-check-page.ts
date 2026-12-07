import {
  CA_CERT_PATH,
  HTTPS_CHECK_PATH,
  HTTPS_CHECK_WORKER_PATH,
  PRODUCT_NAME,
} from '@onart/contracts';
import { resolve, uk } from '@onart/i18n';
import { en } from '@onart/i18n/en';

import type { Language } from '@onart/i18n';

/** The page's words in each language (the trees are read in the pages the server serves, and nowhere else in it). */
const WORDS = { uk: uk.server.http.httpsCheckPage, en: en.server.http.httpsCheckPage };

type Words = (typeof WORDS)[Language];

/** The language an `Accept-Language` header asks for: its tags in order, through the trees' `resolve` (English when none is ours). */
export const checkLanguage = (header: string | undefined): Language =>
  resolve(
    (header ?? '')
      .split(',')
      .map((part) => part.split(';')[0]?.trim() ?? '')
      .filter((tag) => tag !== ''),
  );

/** The name of the cookie the page sets with `Secure`; the studio reads it back from the post. */
export const CHECK_COOKIE = 'onart_check';

/** The header the page posts with: it is the studio's own page, so the forged-request guard is satisfied by it. */
const CLIENT = 'check';

/** What the service worker is: it answers every fetch with the network (an installable page needs a fetch handler). */
export const CHECK_WORKER_SCRIPT =
  "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('fetch', () => undefined);\n";

/** The Content-Security-Policy of the page: its one inline script and style carry the request's nonce, nothing else loads. */
export const checkPolicy = (nonce: string): string =>
  [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; ');

const STYLE = `
body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:16px;background:#0e0e0e;color:#e8e8e8}
a,button{color:#e8e8e8}
button{font:inherit;padding:10px 14px;margin:4px 8px 4px 0;background:#2a2a2a;border:1px solid #555;border-radius:8px}
code,pre{background:#181818;padding:2px 6px;border-radius:6px;word-break:break-all;white-space:pre-wrap}
h1{font-size:20px}
`;

/** The measuring script: runs the browser's https checks, shows them and posts them to the studio. */
const script = (words: Words): string => `
const T = ${scriptJson(words)};
const show = document.getElementById('result');
const say = (text) => { show.textContent = text; };
const answer = async (run) => { try { await run(); return 'ok'; } catch { return 'refused'; } };
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(no, ms))]);
let installPrompt = false;
addEventListener('beforeinstallprompt', () => { installPrompt = true; });

async function measure() {
  let cookieStored = false;
  try {
    document.cookie = '${CHECK_COOKIE}=1; Secure; SameSite=Strict; Path=${HTTPS_CHECK_PATH}; Max-Age=600';
    cookieStored = document.cookie.includes('${CHECK_COOKIE}=1');
  } catch { cookieStored = false; }
  const clip = navigator.clipboard;
  return {
    protocol: location.protocol,
    host: location.hostname.slice(0, 100),
    isSecureContext: window.isSecureContext,
    clipboardWrite: clip && clip.writeText ? await answer(() => within(clip.writeText('onart'), 3000)) : 'absent',
    clipboardRead: clip && clip.readText ? await answer(() => within(clip.readText(), 3000)) : 'absent',
    serviceWorker: navigator.serviceWorker
      ? await answer(() => within(navigator.serviceWorker.register('${HTTPS_CHECK_WORKER_PATH}', { scope: '${HTTPS_CHECK_PATH}/' }), 5000))
      : 'absent',
    installPrompt,
    cookieStored,
    userAgent: navigator.userAgent.slice(0, 300),
  };
}

async function post(report) {
  const res = await fetch('${HTTPS_CHECK_PATH}', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-onart-client': '${CLIENT}' },
    body: JSON.stringify(report),
  });
  return res.ok ? T.recorded : res.status === 401 ? T.needPassword : T.failed + ' ' + res.status;
}

let last;
async function run(warned) {
  say(T.measuring);
  last = await measure();
  await new Promise((done) => setTimeout(done, 2500)); // beforeinstallprompt comes after the page settles
  last.installPrompt = installPrompt;
  if (warned !== undefined) { last.sawWarning = warned; }
  let sent;
  try { sent = await post(last); } catch { sent = T.silent; }
  say(JSON.stringify(last, null, 2) + '\\n\\n' + sent);
}

document.getElementById('again').addEventListener('click', () => { void run(undefined); });
document.getElementById('warned').addEventListener('click', () => { void run(true); });
document.getElementById('clean').addEventListener('click', () => { void run(false); });
void run(undefined);
`;

/** The words the script shows, as a JavaScript literal that cannot close the script element. */
const scriptJson = (words: Words): string =>
  JSON.stringify({
    measuring: words.measuring,
    recorded: words.recorded,
    needPassword: words.needPassword,
    failed: words.failed,
    silent: words.silent,
  }).replaceAll('<', '\\u003c');

/** Escapes text for HTML. */
const escape = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${String(char.charCodeAt(0))};`);

/**
 * The check page: the root's fingerprint and its download, then the measurements a phone's browser makes over this address,
 * posted to the studio. `nonce` is the request's own, the one the policy lets the inline script and style carry; `language`
 * is the one the request's `Accept-Language` resolved to.
 */
export const checkPage = (fingerprint: string, nonce: string, language: Language): string => {
  const words = WORDS[language];
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<link rel="manifest" href="/app/manifest.webmanifest">
<title>${PRODUCT_NAME}: ${words.title}</title>
<style nonce="${nonce}">${STYLE}</style></head>
<body>
<h1>${PRODUCT_NAME}: ${words.title}</h1>
<p>${words.rootFingerprint}</p>
<p><code>${escape(fingerprint)}</code></p>
<p><a href="${CA_CERT_PATH}">${words.downloadRoot}</a></p>
<p>${words.warnedQuestion}</p>
<p><button id="warned" type="button">${words.warned}</button><button id="clean" type="button">${words.clean}</button></p>
<pre id="result">${words.waiting}</pre>
<p><button id="again" type="button">${words.again}</button></p>
<script nonce="${nonce}">${script(words)}</script>
</body></html>
`;
};
