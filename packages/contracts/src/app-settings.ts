import { z } from 'zod';

import { SourceKeysPatchSchema, SourceKeysSettingsSchema } from './source-keys.ts';
import { UpdateSettingsPatchSchema, UpdateSettingsSchema } from './update.ts';

// The update's shapes (its status, the release, its settings) are public through this file, which index.ts re-exports whole.
export * from './update.ts';

/**
 * How many rows the window's action history keeps: `default` while the setting is absent, `min` and `max` its
 * range. The only owner of the numbers: the server's schema, the settings slider and the SPA's journal all read this.
 */
export const HISTORY_DEPTH = { min: 15, max: 200, default: 50 } as const;

/** The depth of the action history: a whole number of rows from {@link HISTORY_DEPTH}.min to .max. */
export const HistoryDepthSchema = z.int().min(HISTORY_DEPTH.min).max(HISTORY_DEPTH.max);

/** The «Дій в історії» part of «Застосунок»: how many acts the journal keeps. */
export const HistorySettingsSchema = z.strictObject({ depth: HistoryDepthSchema });
/** The «Дій в історії» part of «Застосунок». */
export type HistorySettings = z.infer<typeof HistorySettingsSchema>;

/** A change of the history's depth; a missing key stays as it is. */
export const HistorySettingsPatchSchema = z.strictObject({ depth: HistoryDepthSchema.optional() });
/** A change of the history's depth. */
export type HistorySettingsPatch = z.input<typeof HistorySettingsPatchSchema>;

/**
 * The «Клавіші однією літерою» switch of «Застосунок»: whether a key of one letter or digit with no modifier acts. On by
 * default (today's keys keep working); the SPA's key table reads it live (`shared/lib/shortcuts.ts`).
 */
export const KeysSettingsSchema = z.strictObject({ singleLetter: z.boolean() });
/** The «Клавіші однією літерою» part of «Застосунок». */
export type KeysSettings = z.infer<typeof KeysSettingsSchema>;

/** A change of the keys' switch; a missing key stays as it is. */
export const KeysSettingsPatchSchema = z.strictObject({ singleLetter: z.boolean().optional() });
/** A change of the keys' switch. */
export type KeysSettingsPatch = z.input<typeof KeysSettingsPatchSchema>;

/** The «Застосунок» sections `SettingsSchema` carries (the history, the one-letter keys and which source keys are stored), each optional so a client written before it still parses; the server always fills them. */
export const AppSettingsShape = {
  history: HistorySettingsSchema.optional(),
  keys: KeysSettingsSchema.optional(),
  /** Which keys of the sources are stored («Ключі джерел», never their text). */
  sourceKeys: SourceKeysSettingsSchema.optional(),
  /** The release repository and whether its token is stored («Оновлення», never the token's text). */
  update: UpdateSettingsSchema.optional(),
};

/** The same sections as `settings.set` takes them. */
export const AppSettingsPatchShape = {
  history: HistorySettingsPatchSchema.optional(),
  keys: KeysSettingsPatchSchema.optional(),
  sourceKeys: SourceKeysPatchSchema.optional(),
  update: UpdateSettingsPatchSchema.optional(),
};
