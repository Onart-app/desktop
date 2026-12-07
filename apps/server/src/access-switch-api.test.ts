import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { hashPassword } from './access-password.ts';
import { PASSWORD, enter, status, unlock, useAccessStudio } from './testing/access-studio.ts';
import { deviceClient } from './testing/device-http.ts';
import { refusalOf } from './testing/refusal.ts';

const { dataDir, startStudio } = useAccessStudio();

/** The `access` section of `config.json` as the file holds it. */
const storedAccess = (): Record<string, unknown> => {
  const file = JSON.parse(readFileSync(join(dataDir(), 'config.json'), 'utf8')) as {
    access?: Record<string, unknown>;
  };
  return file.access ?? {};
};

describe('the switch apart from the password', () => {
  it('asks another device for the password only while the switch is on', async () => {
    const s = await startStudio();
    const stored = await s.local.settings.set({ access: { password: PASSWORD } });
    expect(stored.access).toEqual({ passwordSet: true, passwordOn: false });
    expect(await status(s)).toEqual({ locked: false });
    expect((await safe(deviceClient(s.port, s.host).projects.list())).error).toBeNull();
    // a kept hash is not judged while the switch is off: unlock cannot be used to probe it
    expect(await unlock(s, 'not-the-password')).toMatchObject({ status: 200, cookies: [] });

    const on = await s.local.settings.set({ access: { passwordOn: true } });
    expect(on.access).toEqual({ passwordSet: true, passwordOn: true });
    expect(await status(s)).toEqual({ locked: true });
    expect((await refusalOf(deviceClient(s.port, s.host).projects.list())).code).toBe(
      'UNAUTHORIZED',
    );
    expect((await unlock(s, PASSWORD)).status).toBe(200);
  });

  it('keeps the hash while the switch is off, and a password changed then signs the old devices out', async () => {
    const s = await startStudio(PASSWORD);
    const cookie = await enter(s);
    const hash = storedAccess().passwordHash;
    expect(hash).toMatch(/^scrypt\$/);

    const off = await s.local.settings.set({ access: { passwordOn: false } });
    expect(off.access).toEqual({ passwordSet: true, passwordOn: false });
    expect(storedAccess().passwordHash).toBe(hash);
    expect((await safe(deviceClient(s.port, s.host).projects.list())).error).toBeNull();

    // the field works with the switch off, and leaves it off
    const changed = await s.local.settings.set({ access: { password: 'a-new-secret' } });
    expect(changed.access).toEqual({ passwordSet: true, passwordOn: false });
    expect(storedAccess().passwordHash).not.toBe(hash);

    await s.local.settings.set({ access: { passwordOn: true } });
    expect((await refusalOf(deviceClient(s.port, s.host, cookie).projects.list())).code).toBe(
      'UNAUTHORIZED',
    );
    expect((await unlock(s, PASSWORD)).status).toBe(401);
    expect((await unlock(s, 'a-new-secret')).status).toBe(200);
  });

  it('forgets the password and turns the switch off with it, and a password set again does not turn it on', async () => {
    const s = await startStudio(PASSWORD);
    const forgotten = await s.local.settings.set({ access: { password: '' } });
    expect(forgotten.access).toEqual({ passwordSet: false, passwordOn: false });
    expect(storedAccess()).not.toHaveProperty('passwordHash');
    expect(await status(s)).toEqual({ locked: false });

    const again = await s.local.settings.set({ access: { password: PASSWORD } });
    expect(again.access).toEqual({ passwordSet: true, passwordOn: false });
    expect(await status(s)).toEqual({ locked: false });
  });

  it('refuses the switch turned on with no password stored, with typed details, and writes nothing', async () => {
    const s = await startStudio();
    const refused = await refusalOf(s.local.settings.set({ access: { passwordOn: true } }));
    expect(refused.code).toBe('INVALID_INPUT');
    expect(refused.data).toMatchObject({ key: 'access.passwordOn', reason: 'no-password' });
    expect((await s.local.settings.get()).access).toEqual({
      passwordSet: false,
      passwordOn: false,
    });
    expect(storedAccess()).toEqual({});

    // a password given in the same call is a password; one forgotten in it is none
    const together = await s.local.settings.set({
      access: { password: PASSWORD, passwordOn: true },
    });
    expect(together.access).toEqual({ passwordSet: true, passwordOn: true });
    const forgotten = await refusalOf(
      s.local.settings.set({ access: { password: '', passwordOn: true } }),
    );
    expect(forgotten.data).toMatchObject({ key: 'access.passwordOn', reason: 'no-password' });
    expect((await s.local.settings.get()).access).toEqual({ passwordSet: true, passwordOn: true });
  });

  it('reads a config from before the switch (a hash and no switch) as on, and keeps it on through a new password', async () => {
    writeFileSync(
      join(dataDir(), 'config.json'),
      JSON.stringify({ access: { passwordHash: await hashPassword(PASSWORD) } }),
    );
    const s = await startStudio();
    expect((await s.local.settings.get()).access).toEqual({ passwordSet: true, passwordOn: true });
    expect(await status(s)).toEqual({ locked: true });
    expect((await unlock(s, PASSWORD)).status).toBe(200);

    const changed = await s.local.settings.set({ access: { password: 'a-new-secret' } });
    expect(changed.access).toEqual({ passwordSet: true, passwordOn: true });
    expect(await status(s)).toEqual({ locked: true });
  });
});
