import { describe, expect, it } from 'vitest';

import { ERROR_HTTP_STATUS } from './errors.ts';
import {
  AccessSettingsPatchSchema,
  AccessSettingsSchema,
  PASSWORD_MAX,
  PASSWORD_MIN,
  PasswordPatchSchema,
  UnlockInputSchema,
  UnlockRefusalSchema,
} from './device-password.ts';
import { SettingsSchema, SettingsSetInputSchema } from './settings.ts';

describe('the password of other devices', () => {
  it('takes a password of the allowed length and forgets on an empty one', () => {
    expect(PasswordPatchSchema.safeParse('a'.repeat(PASSWORD_MIN)).success).toBe(true);
    expect(PasswordPatchSchema.safeParse('a'.repeat(PASSWORD_MAX)).success).toBe(true);
    expect(PasswordPatchSchema.safeParse('').success).toBe(true);
    expect(PasswordPatchSchema.safeParse('a'.repeat(PASSWORD_MIN - 1)).success).toBe(false);
    expect(PasswordPatchSchema.safeParse('a'.repeat(PASSWORD_MAX + 1)).success).toBe(false);
  });

  it('keeps the password as typed, spaces included', () => {
    expect(PasswordPatchSchema.parse('  ab  ')).toBe('  ab  ');
  });

  it('shows whether a password is stored and whether it is asked for, and refuses any other key', () => {
    const shown = { passwordSet: true, passwordOn: false };
    expect(AccessSettingsSchema.parse(shown)).toEqual(shown);
    expect(AccessSettingsSchema.safeParse({ ...shown, hash: 'x' }).success).toBe(false);
    expect(AccessSettingsSchema.safeParse({ passwordSet: true }).success).toBe(false);
    expect(AccessSettingsPatchSchema.safeParse({ passwordHash: 'x' }).success).toBe(false);
  });

  it('takes the password and its switch apart in one change', () => {
    expect(AccessSettingsPatchSchema.parse({ passwordOn: false })).toEqual({ passwordOn: false });
    expect(AccessSettingsPatchSchema.parse({ password: 'secret', passwordOn: true })).toEqual({
      password: 'secret',
      passwordOn: true,
    });
    expect(AccessSettingsPatchSchema.safeParse({ passwordOn: 'yes' }).success).toBe(false);
  });

  it('is an optional section of the settings and of settings.set, live', () => {
    expect(SettingsSetInputSchema.parse({ access: { password: 'secret' } })).toEqual({
      access: { password: 'secret' },
    });
    // a client written before the `access` setting existed still parses a studio's settings with no `access`
    expect(SettingsSchema.shape.access.safeParse(undefined).success).toBe(true);
  });

  it('describes the unlock call: the body and its two refusals', () => {
    expect(UnlockInputSchema.safeParse({ password: 'x' }).success).toBe(true);
    expect(UnlockInputSchema.safeParse({ password: 'x', extra: 1 }).success).toBe(false);
    expect(UnlockRefusalSchema.safeParse({ reason: 'wait', retryAfterSec: 20 }).success).toBe(true);
    expect(UnlockRefusalSchema.safeParse({ reason: 'nope' }).success).toBe(false);
    expect(ERROR_HTTP_STATUS.UNAUTHORIZED).toBe(401);
  });
});
