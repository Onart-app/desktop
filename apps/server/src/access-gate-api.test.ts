import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ACCESS_STATUS_PATH,
  ACCESS_UNLOCK_PATH,
  DEVICE_COOKIE,
  SettingsGetResultSchema,
} from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import {
  PASSWORD,
  PHONE,
  enter,
  events,
  get,
  status,
  unlock,
  useAccessStudio,
} from './testing/access-studio.ts';
import { cookiePair, deviceClient, openEventStream, rawRequest } from './testing/device-http.ts';
import { refusalOf } from './testing/refusal.ts';
import { eventsOf } from './testing/studio-world.ts';

const DAY = 24 * 60 * 60 * 1000;

const { time, dataDir, startStudio } = useAccessStudio();

describe('the password switched on', () => {
  it('refuses another device without a session everywhere but unlock, the guard page and health', async () => {
    const s = await startStudio(PASSWORD);
    const phone = deviceClient(s.port, s.host);

    // the API and the event stream: oRPC's own UNAUTHORIZED, so the typed client narrows it
    expect((await refusalOf(phone.settings.get())).code).toBe('UNAUTHORIZED');
    expect((await refusalOf(phone.projects.list())).code).toBe('UNAUTHORIZED');
    expect((await refusalOf(phone.events(undefined, { lastEventId: '0' }))).code).toBe(
      'UNAUTHORIZED',
    );
    // previews and originals, the live preview, the Hugging Face pictures, anything else
    for (const path of [
      '/files/frm_0000000000',
      '/files/frm_0000000000?w=256',
      '/assets/ast_0000000000',
      '/jobs/job_0000000000/preview',
      `/hub/images/${'a'.repeat(32)}`,
      '/no/such/route',
      ACCESS_UNLOCK_PATH,
    ]) {
      const answer = await get(s, path);
      expect(answer.status, path).toBe(401);
      expect(JSON.parse(answer.text), path).toMatchObject({ code: 'UNAUTHORIZED' });
    }

    // what stays open
    expect((await get(s, '/health')).status).toBe(200);
    expect((await get(s, '/')).status).toBe(302);
    expect((await get(s, '/app/')).status).not.toBe(401);
    expect((await get(s, '/app/assets/missing.js')).status).not.toBe(401);
    expect(await status(s)).toEqual({ locked: true });
  });

  it('asks the PC itself for nothing', async () => {
    const s = await startStudio(PASSWORD);
    expect((await safe(s.local.settings.get())).error).toBeNull();
    expect((await safe(s.local.events(undefined, { lastEventId: '0' }))).error).toBeNull();
    const status = await fetch(`http://127.0.0.1:${String(s.port)}${ACCESS_STATUS_PATH}`);
    expect(await status.json()).toEqual({ locked: false });
    const file = await fetch(`http://127.0.0.1:${String(s.port)}/files/frm_0000000000`);
    expect(file.status).toBe(404);
  });

  it('ends the event stream of a device when the password is changed, forgotten or switched off, not the PC’s', async () => {
    for (const next of [
      { password: 'another-password' },
      { password: '' },
      { passwordOn: false },
    ]) {
      const s = await startStudio(PASSWORD);
      const stream = openEventStream({ port: s.port, host: s.host, cookie: await enter(s) });
      const pc = await s.local.events(undefined, { lastEventId: '0' });
      let pcSeen = 0;
      void (async () => {
        for await (const event of pc) {
          pcSeen += event.id > 0 ? 1 : 0;
        }
      })().catch(() => undefined);
      await waitFor(() => stream.bytes() > 0, 'the device stream to open');
      await s.local.settings.set({ access: next });
      // the change itself is an event: the device's stream sees it, asks the gate again and ends
      await waitFor(() => stream.ended(), 'the device stream to end');
      expect(stream.ended()).toBe(true);
      const before = pcSeen;
      await s.local.settings.set({ network: { allowedHosts: [PHONE, 'again.test'] } });
      await waitFor(() => pcSeen > before, 'the pc stream to see the change');
      expect(pcSeen).toBeGreaterThan(before);
      await pc.return(undefined);
    }
  });

  it('lets a device in on the right password: an httpOnly, secure, strict cookie of about 180 days', async () => {
    const s = await startStudio(PASSWORD);
    const answer = await unlock(s, PASSWORD);
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text)).toEqual({ ok: true });
    const line = answer.cookies[0] ?? '';
    expect(line).toContain(`${DEVICE_COOKIE}=`);
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/SameSite=Strict/i);
    expect(line).toMatch(/Secure/i);
    expect(line).toMatch(/Path=\//);
    expect(line).toContain(`Max-Age=${String((180 * DAY) / 1000)}`);
    // the token is nowhere in the body, and the studio keeps only its hash
    const token = cookiePair(line).split('=')[1] ?? '';
    expect(answer.text).not.toContain(token);
    expect(readFileSync(join(dataDir(), 'devices.json'), 'utf8')).not.toContain(token);

    const cookie = cookiePair(line);
    const phone = deviceClient(s.port, s.host, cookie);
    expect((await safe(phone.projects.list())).error).toBeNull();
    expect((await events(s, cookie)).status).toBe(200);
    expect((await events(s)).status).toBe(401);
    expect((await get(s, '/files/frm_0000000000', cookie)).status).toBe(404);
    expect(await status(s, cookie)).toEqual({ locked: false });
    // a device without the cookie is still held
    expect((await refusalOf(deviceClient(s.port, s.host).projects.list())).code).toBe(
      'UNAUTHORIZED',
    );
  });

  it('refuses a wrong password, a malformed one and an oversized one, and sets no cookie', async () => {
    const s = await startStudio(PASSWORD);
    const wrong = await unlock(s, 'not-it');
    expect(wrong.status).toBe(401);
    expect(wrong.cookies).toEqual([]);
    expect(JSON.parse(wrong.text)).toMatchObject({
      code: 'UNAUTHORIZED',
      details: { reason: 'wrong-password' },
    });
    const bad = await rawRequest({
      port: s.port,
      host: s.host,
      method: 'POST',
      path: ACCESS_UNLOCK_PATH,
      body: '{"nope":1}',
    });
    expect(bad.status).toBe(400);
    const huge = await unlock(s, 'x'.repeat(10_000));
    expect(huge.status).toBe(400);
    expect(huge.cookies).toEqual([]);
  });

  it('slows a client down after wrong passwords: a growing wait in which even the right password waits', async () => {
    const s = await startStudio(PASSWORD);
    for (let i = 0; i < 5; i += 1) {
      const answer = await unlock(s, `wrong-${String(i)}`);
      expect(JSON.parse(answer.text)).toMatchObject({ details: { reason: 'wrong-password' } });
    }
    const waiting = await unlock(s, 'wrong-5');
    expect(waiting.status).toBe(401);
    expect(JSON.parse(waiting.text)).toMatchObject({
      details: { reason: 'wait', retryAfterSec: 10 },
    });
    expect(waiting.headers.get('retry-after')).toBe('10');

    // during the wait the right password is not even judged
    const early = await unlock(s, PASSWORD);
    expect(JSON.parse(early.text)).toMatchObject({ details: { reason: 'wait' } });
    expect(early.cookies).toEqual([]);

    time.at += 10_000;
    const second = await unlock(s, 'wrong-6');
    expect(JSON.parse(second.text)).toMatchObject({
      details: { reason: 'wait', retryAfterSec: 20 },
    });
    time.at += 20_000;
    const right = await unlock(s, PASSWORD);
    expect(right.status).toBe(200);
    // a right password clears the count
    expect(JSON.parse((await unlock(s, 'wrong-again')).text)).toMatchObject({
      details: { reason: 'wrong-password' },
    });
  });

  it('judges parallel guesses from one client one at a time', async () => {
    const s = await startStudio(PASSWORD);
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, i) => unlock(s, `guess-${String(i)}`)),
    );
    const judged = answers.filter(
      (answer) =>
        (JSON.parse(answer.text) as { details: { reason: string } }).details.reason ===
        'wrong-password',
    );
    expect(judged.length).toBeLessThan(8);
    expect(judged.length).toBeGreaterThanOrEqual(1);
  });
});

describe('signing devices out', () => {
  it('a new password signs every device out, and only the new one lets a device in', async () => {
    const s = await startStudio(PASSWORD);
    const cookie = await enter(s);
    const phone = deviceClient(s.port, s.host, cookie);
    expect((await safe(phone.projects.list())).error).toBeNull();

    await s.local.settings.set({ access: { password: 'a-new-secret' } });
    expect((await refusalOf(phone.projects.list())).code).toBe('UNAUTHORIZED');
    expect(JSON.parse((await unlock(s, PASSWORD)).text)).toMatchObject({
      details: { reason: 'wrong-password' },
    });
    const answer = await unlock(s, 'a-new-secret');
    expect(answer.status).toBe(200);
    expect(
      (
        await safe(
          deviceClient(s.port, s.host, cookiePair(answer.cookies[0] ?? '')).projects.list(),
        )
      ).error,
    ).toBeNull();
    // and the old device stays out
    expect((await refusalOf(phone.projects.list())).code).toBe('UNAUTHORIZED');
  });

  it('forgetting the password opens the door to all and removes the hash; the same password set and switched on again signs the old devices out', async () => {
    const s = await startStudio(PASSWORD);
    const cookie = await enter(s);

    const off = await s.local.settings.set({ access: { password: '' } });
    expect(off.access).toEqual({ passwordSet: false, passwordOn: false });
    expect((await safe(deviceClient(s.port, s.host).projects.list())).error).toBeNull();
    const stored = JSON.parse(readFileSync(join(dataDir(), 'config.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(JSON.stringify(stored.access ?? {})).not.toContain('scrypt');

    await s.local.settings.set({ access: { password: PASSWORD, passwordOn: true } });
    // the same password, a new salt: the cookie of the first time does not come back to life
    expect((await refusalOf(deviceClient(s.port, s.host, cookie).projects.list())).code).toBe(
      'UNAUTHORIZED',
    );
  });
});

describe('the hash stays on the server', () => {
  it('is in config.json as a salted scrypt hash and in no answer the studio gives', async () => {
    const s = await startStudio();
    const set = await s.local.settings.set({ access: { password: PASSWORD } });
    expect(set.access).toEqual({ passwordSet: true, passwordOn: false });

    const file = readFileSync(join(dataDir(), 'config.json'), 'utf8');
    expect(file).toMatch(/"passwordHash": "scrypt\$/);
    expect(file).not.toContain(PASSWORD);

    const got = await s.local.settings.get();
    expect(SettingsGetResultSchema.parse(got).access).toEqual({
      passwordSet: true,
      passwordOn: false,
    });
    for (const text of [JSON.stringify(got), JSON.stringify(set)]) {
      expect(text).not.toContain('scrypt');
      expect(text).not.toContain(PASSWORD);
    }
    // the event that tells every window about the change carries no hash either; read from the store the stream replays
    // from, because an open stream that waits for a count of events never ends when one is missing
    const seen = eventsOf(s.studio, 'settings.changed').map((event) => JSON.stringify(event.data));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen.join('')).not.toContain('scrypt');
    expect(seen.join('')).not.toContain(PASSWORD);
    expect(seen.join('')).toContain('"passwordSet":true');
  });

  it('can be set only on the PC itself, whatever session another device holds', async () => {
    const s = await startStudio(PASSWORD);
    const phone = deviceClient(s.port, s.host, await enter(s));
    expect((await refusalOf(phone.settings.set({ access: { password: '' } }))).code).toBe(
      'FORBIDDEN',
    );
    expect((await refusalOf(phone.settings.set({ access: { password: 'takeover-1' } }))).code).toBe(
      'FORBIDDEN',
    );
    expect((await s.local.settings.get()).access).toEqual({ passwordSet: true, passwordOn: true });
  });
});
