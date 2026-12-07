import { z } from 'zod';

/**
 * The sources that ask for a key or a token: a key is an option, never a duty. A catalog lists what needs one with
 * none stored, its download stands locked, and with one stored in «Ключі джерел» the download works. The names are the catalogs'
 * providers (`PROVIDERS`): Hugging Face's gated repos take a token, Civitai's files a key.
 */
export const SOURCE_KEYS = ['huggingface', 'civitai'] as const;
/** The schema of a source that takes a key. */
export const SourceKeyNameSchema = z.enum(SOURCE_KEYS);
/** A source that takes a key or a token. */
export type SourceKeyName = z.infer<typeof SourceKeyNameSchema>;

/** The longest key or token the studio takes (Hugging Face's are 37 characters, Civitai's 32): it only stops a wrong paste. */
export const SOURCE_KEY_MAX = 512;

/**
 * A key as `settings.set` takes it: trimmed; the empty string forgets it. Visible ASCII only: a character an HTTP header cannot carry (a
 * zero-width space pasted with the key, which `trim` keeps) would make every request that sends it throw before it leaves.
 */
export const SourceKeyTextSchema = z
  .string()
  .trim()
  .max(SOURCE_KEY_MAX)
  .regex(/^[\x21-\x7e]*$/, 'A key is visible ASCII with no spaces');

/**
 * The «Ключі джерел» part as `settings.get` shows it (the way of every secret): only whether each key is stored. The text of a key
 * never leaves the server, so no client, agent or log can read it.
 */
export const SourceKeysSettingsSchema = z.strictObject({
  huggingfaceSet: z.boolean(),
  civitaiSet: z.boolean(),
});
/** Which source keys are stored. */
export type SourceKeysSettings = z.infer<typeof SourceKeysSettingsSchema>;

/** A change of the keys; a missing key stays, `''` forgets one. Only the user sets them (`settings.set` naming `sourceKeys` is PC-only and refused to an agent). */
export const SourceKeysPatchSchema = z.strictObject({
  huggingface: SourceKeyTextSchema.optional(),
  civitai: SourceKeyTextSchema.optional(),
});
/** A change of the keys. */
export type SourceKeysPatch = z.input<typeof SourceKeysPatchSchema>;

/** The keys as `config.json` holds them: the text itself, never empty (a forgotten key has no entry). */
export const SourceKeysFileSchema = z.strictObject({
  huggingface: z.string().min(1).max(SOURCE_KEY_MAX).optional(),
  civitai: z.string().min(1).max(SOURCE_KEY_MAX).optional(),
});
/** The keys as `config.json` holds them. */
export type SourceKeysFile = z.infer<typeof SourceKeysFileSchema>;
