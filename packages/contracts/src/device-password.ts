import { z } from 'zod';

/**
 * The password for other devices: an option in «Мережа», off by default. While its switch is on, a request
 * that does not come from the PC itself needs a device session — a cookie the studio gives to a device that knew the password.
 * No accounts, no names: one password. The shapes here are what the settings, the unlock call and the guard page share; the
 * rules (who is the PC, how a device is remembered, how many tries) are the server's, `apps/server/src/http/access-gate.ts`.
 */

/** The shortest password the studio takes: it guards a home network, not a bank, but not an empty or one-letter one. */
export const PASSWORD_MIN = 4;

/** The longest password (a bound on what the hash and the unlock call have to chew). */
export const PASSWORD_MAX = 128;

/**
 * The password as `settings.set` takes it (`access.password`): the empty string forgets it (`access.passwordOn` goes off,
 * every remembered device is signed out); any other text is the new password, `PASSWORD_MIN`–`PASSWORD_MAX` characters, kept
 * as typed (no trimming: a space may be part of it). The studio keeps only a salted hash, never this text.
 */
export const PasswordPatchSchema = z
  .string()
  .max(PASSWORD_MAX)
  .refine((password) => password === '' || password.length >= PASSWORD_MIN, {
    message: `The password needs at least ${String(PASSWORD_MIN)} characters`,
  });

/**
 * The access section as `settings.get` shows it: whether a password is stored (`passwordSet`) and whether other devices must
 * give it (`passwordOn`). The two are apart: a password is kept while the switch is off, and changed whatever the switch says;
 * `passwordOn` is never true without `passwordSet`. The hash never leaves the server, and the password itself is not kept anywhere.
 */
export const AccessSettingsSchema = z.strictObject({
  passwordSet: z.boolean(),
  passwordOn: z.boolean(),
});
/** The access section as settings show it. */
export type AccessSettings = z.infer<typeof AccessSettingsSchema>;

/**
 * A change of the access section. `password` sets or changes the stored password (signing every remembered device out), `''`
 * forgets it and so turns `passwordOn` off. `passwordOn` is the switch: off keeps the stored password, on needs one stored
 * (already, or given in the same call) and is refused otherwise ({@link AccessRefusalDetailsSchema}). PC-only like the rest of
 * `settings.set`.
 */
export const AccessSettingsPatchSchema = z.strictObject({
  password: PasswordPatchSchema.optional(),
  passwordOn: z.boolean().optional(),
});
/** A change of the access section. */
export type AccessSettingsPatch = z.input<typeof AccessSettingsPatchSchema>;

/** Why `settings.set` refuses a change of the access section that the shapes let through: the switch cannot go on with no password stored. */
export const ACCESS_REFUSAL_REASONS = ['no-password'] as const;

/**
 * The typed `details` of the `INVALID_INPUT` that refuses `access.passwordOn: true` while no password is stored (and none is
 * given in the same call): `key` names the setting, `reason` is `no-password`. The window words it from these, never from the message.
 */
export const AccessRefusalDetailsSchema = z.object({
  key: z.literal('access.passwordOn'),
  reason: z.enum(ACCESS_REFUSAL_REASONS),
});
/** The typed `details` of a refused password switch. */
export type AccessRefusalDetails = z.infer<typeof AccessRefusalDetailsSchema>;

/** Where the guard page asks whether it is needed (`GET`, answered to everyone, even without a session). */
export const ACCESS_STATUS_PATH = '/access/status';

/** Where the guard page sends the password (`POST` with {@link UnlockInputSchema}, the one call open without a session). */
export const ACCESS_UNLOCK_PATH = '/access/unlock';

/** The name of the cookie that holds a device's session token (httpOnly, SameSite=Strict, about 180 days). */
export const DEVICE_COOKIE = 'onart_device';

/** How long a device stays remembered, in days. */
export const DEVICE_SESSION_DAYS = 180;

/**
 * The answer of {@link ACCESS_STATUS_PATH}: whether THIS request is held at the door. False for the PC itself, for a device
 * with a valid session and when no password is set; true for any other device that has not entered the password.
 */
export const AccessStatusSchema = z.object({ locked: z.boolean() });
/** The answer of the access status call. */
export type AccessStatus = z.infer<typeof AccessStatusSchema>;

/** The body of the unlock call: the password as typed. */
export const UnlockInputSchema = z.strictObject({ password: z.string().max(PASSWORD_MAX) });
/** The body of the unlock call. */
export type UnlockInput = z.infer<typeof UnlockInputSchema>;

/** The answer of a good unlock; the device token travels in the cookie, never in the body. */
export const UnlockResultSchema = z.object({ ok: z.literal(true) });
/** The answer of a good unlock. */
export type UnlockResult = z.infer<typeof UnlockResultSchema>;

/** Why an unlock was refused (`UNAUTHORIZED` details): the password was wrong, or too many tries and the device must wait. */
export const UNLOCK_REFUSAL_REASONS = ['wrong-password', 'wait'] as const;

/**
 * The `details` of the `UNAUTHORIZED` an unlock is refused with. `wait` says how long, in whole seconds, before the next
 * try is looked at (the wait grows with every wrong try after the first few); a password given during the wait is not judged.
 */
export const UnlockRefusalSchema = z.object({
  reason: z.enum(UNLOCK_REFUSAL_REASONS),
  retryAfterSec: z.int().min(1).optional(),
});
/** The `details` of a refused unlock. */
export type UnlockRefusal = z.infer<typeof UnlockRefusalSchema>;

/** The `details.reason` of the `UNAUTHORIZED` every other call gets without a session. */
export const PASSWORD_REQUIRED_REASON = 'password-required';
