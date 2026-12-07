import { z } from 'zod';

/**
 * What another device (the phone, a second PC) may do in the studio, beyond reading: five rights the user switches on this PC. Each
 * procedure of the contract sits under one right or under «always this PC» (`access.ts`, `remoteDoorOf`); the server's remote guard
 * refuses what a right switched off covers, live. Agents on this PC and loopback calls never meet these rights.
 */

/** The rights, in the order the settings page lists them. */
export const REMOTE_RIGHTS = ['generate', 'models', 'engine', 'settings', 'destroy'] as const;

/** One right of another device. */
export type RemoteRight = (typeof REMOTE_RIGHTS)[number];

/** The rights as `settings.get` shows them: every one, on or off. */
export const RemoteRightsSchema = z.strictObject({
  /** New frames, upscales, ratings, the trash: everything open to any device whose effect is not a read. */
  generate: z.boolean(),
  /** Downloading, stopping and deleting models (diffusion, LoRA, GGUF, helpers). */
  models: z.boolean(),
  /** Starting and stopping the engine, loading models into memory, restarting the llama-server. */
  engine: z.boolean(),
  /** Changing the studio's settings (not the network, the password, these rights or a path) and updating the engine. */
  settings: z.boolean(),
  /** Deleting projects, workspaces and frames for good. */
  destroy: z.boolean(),
});
/** The rights as settings show them. */
export type RemoteRights = z.infer<typeof RemoteRightsSchema>;

/** What a studio that stored nothing grants: other devices read and generate, nothing more. */
export const DEFAULT_REMOTE_RIGHTS: RemoteRights = {
  generate: true,
  models: false,
  engine: false,
  settings: false,
  destroy: false,
};

/** A change of the rights; a missing key stays as it is. */
export const RemoteRightsPatchSchema = z.strictObject({
  generate: z.boolean().optional(),
  models: z.boolean().optional(),
  engine: z.boolean().optional(),
  settings: z.boolean().optional(),
  destroy: z.boolean().optional(),
});
/** A change of the rights. */
export type RemoteRightsPatch = z.input<typeof RemoteRightsPatchSchema>;

/** The «Мережа → Що можна з інших пристроїв» part of the settings. */
export const RemoteSettingsSchema = z.strictObject({ rights: RemoteRightsSchema });
/** The part of the settings that names what other devices may do. */
export type RemoteSettings = z.infer<typeof RemoteSettingsSchema>;

/** A change of the part; only this PC writes it (`settings.set` of `remote` is never a right: it is «always this PC»). */
export const RemoteSettingsPatchSchema = z.strictObject({
  rights: RemoteRightsPatchSchema.optional(),
});
/** A change of the part. */
export type RemoteSettingsPatch = z.input<typeof RemoteSettingsPatchSchema>;

/** Why the server refused a call from another device because a right is off: the `details.reason` of that `FORBIDDEN`. */
export const RIGHT_OFF_REASON = 'right-off';

/**
 * The typed `details` of the `FORBIDDEN` that refuses a procedure a switched-off right covers: `reason` is
 * {@link RIGHT_OFF_REASON}, `right` the one to switch on. The window words it from these, never from the message.
 */
export const RightOffDetailsSchema = z.object({
  procedure: z.string(),
  reason: z.literal(RIGHT_OFF_REASON),
  right: z.enum(REMOTE_RIGHTS),
});
/** The typed `details` of a call refused for a right that is off. */
export type RightOffDetails = z.infer<typeof RightOffDetailsSchema>;
