import { uk } from '@onart/i18n';
import { Hono } from 'hono';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';

import { mountHttps } from './https-routes.ts';

const FINGERPRINT = 'AA:BB:CC';

const check = async (acceptLanguage?: string): Promise<{ html: string; vary: string | null }> => {
  const app = new Hono();
  mountHttps(app, {
    identity: { root: () => Promise.resolve({ fingerprint: FINGERPRINT, certPem: 'pem' }) },
    checks: { record: () => Promise.reject(new Error('not used')) },
    log: pino({ level: 'silent' }),
  } as unknown as Parameters<typeof mountHttps>[1]);
  const res = await app.request('/check', {
    headers: acceptLanguage === undefined ? {} : { 'accept-language': acceptLanguage },
  });
  return { html: await res.text(), vary: res.headers.get('vary') };
};

describe('the https check page', () => {
  it('reads in English with lang="en" for a phone that asks for English', async () => {
    const { html, vary } = await check('en-GB,en;q=0.8');
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Download the root');
    expect(html).not.toMatch(/\p{Script=Cyrillic}/u);
    expect(html).toContain(FINGERPRINT);
    expect(vary).toBe('Accept-Language');
  });

  it('reads as it always did in Ukrainian for a phone that asks for Ukrainian', async () => {
    const { html } = await check('uk-UA,uk;q=0.9,en;q=0.5');
    expect(html).toContain('<html lang="uk">');
    expect(html).toContain(uk.server.http.httpsCheckPage.downloadRoot);
    expect(html).toContain(uk.server.http.httpsCheckPage.title);
  });

  it('answers English to a language it does not have and to none', async () => {
    expect((await check('de-DE,fr;q=0.9')).html).toContain('<html lang="en">');
    expect((await check()).html).toContain('<html lang="en">');
  });
});
