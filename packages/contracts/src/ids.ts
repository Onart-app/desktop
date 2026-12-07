import { z } from 'zod';

/**
 * The ID alphabet: Crockford base32 in lower case (no `i`, `l`, `o`, `u`), so an ID typed
 * from a screen in the CLI is unambiguous. The `IdGen` port in core draws from it.
 */
export const ID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/** Number of random characters after the prefix. */
export const ID_RANDOM_LENGTH = 10;

/** The prefix of each entity's ID, by entity. */
export const ID_PREFIXES = {
  project: 'prj',
  thread: 'thr',
  turn: 'trn',
  job: 'job',
  frame: 'frm',
  asset: 'ast',
  profile: 'prf',
  preset: 'pre',
  llmTask: 'llm',
  workspace: 'wsp',
  card: 'crd',
  collection: 'col',
  note: 'nte',
  promptProfile: 'prp',
} as const;

const RANDOM_PART = z.string().regex(new RegExp(`^[${ID_ALPHABET}]{${String(ID_RANDOM_LENGTH)}}$`));

/** A project ID, `prj_` + 10 base32 characters. */
export const ProjectIdSchema = z.templateLiteral([`${ID_PREFIXES.project}_`, RANDOM_PART]);
/** A project ID, `prj_…`. */
export type ProjectId = z.infer<typeof ProjectIdSchema>;

/** A prompt profile he made, `prp_` + 10 base32 characters (the built-in one is `standard`, in `prompt-settings.ts`). */
export const PromptProfileMadeIdSchema = z.templateLiteral([
  `${ID_PREFIXES.promptProfile}_`,
  RANDOM_PART,
]);

/** A workspace ID, `wsp_` + 10 base32 characters. */
export const WorkspaceIdSchema = z.templateLiteral([`${ID_PREFIXES.workspace}_`, RANDOM_PART]);
/** A workspace ID, `wsp_…`. */
export type WorkspaceId = z.infer<typeof WorkspaceIdSchema>;

/** A collection's ID, `col_` + 10 base32 characters. */
export const CollectionIdSchema = z.templateLiteral([`${ID_PREFIXES.collection}_`, RANDOM_PART]);
/** A collection's ID, `col_…`. */
export type CollectionId = z.infer<typeof CollectionIdSchema>;

/** A board note's ID, `nte_` + 10 base32 characters. */
export const NoteIdSchema = z.templateLiteral([`${ID_PREFIXES.note}_`, RANDOM_PART]);
/** A board note's ID, `nte_…`. */
export type NoteId = z.infer<typeof NoteIdSchema>;

/** A thread ID, `thr_` + 10 base32 characters. */
export const ThreadIdSchema = z.templateLiteral([`${ID_PREFIXES.thread}_`, RANDOM_PART]);
/** A thread ID, `thr_…`. */
export type ThreadId = z.infer<typeof ThreadIdSchema>;

/** A turn ID, `trn_` + 10 base32 characters. */
export const TurnIdSchema = z.templateLiteral([`${ID_PREFIXES.turn}_`, RANDOM_PART]);
/** A turn ID, `trn_…`. */
export type TurnId = z.infer<typeof TurnIdSchema>;

/** A job ID, `job_` + 10 base32 characters. */
export const JobIdSchema = z.templateLiteral([`${ID_PREFIXES.job}_`, RANDOM_PART]);
/** A job ID, `job_…`. */
export type JobId = z.infer<typeof JobIdSchema>;

/** A frame ID, `frm_` + 10 base32 characters. */
export const FrameIdSchema = z.templateLiteral([`${ID_PREFIXES.frame}_`, RANDOM_PART]);
/** A frame ID, `frm_…`. */
export type FrameId = z.infer<typeof FrameIdSchema>;

/**
 * A card's ID: the history of a frame's versions. A card takes the ID of its first frame (`frm_…`; every frame
 * that existed before cards is its own card), and a frame that leaves a card takes a fresh `crd_…`. Opaque: compare two, never
 * read a frame ID out of one.
 */
export const CardIdSchema = z.union([
  FrameIdSchema,
  z.templateLiteral([`${ID_PREFIXES.card}_`, RANDOM_PART]),
]);
/** A card's ID, `frm_…` or `crd_…`. */
export type CardId = z.infer<typeof CardIdSchema>;

/** An asset ID (an uploaded ref, stored content-addressed), `ast_` + 10 base32 characters. */
export const AssetIdSchema = z.templateLiteral([`${ID_PREFIXES.asset}_`, RANDOM_PART]);
/** An asset ID, `ast_…`. */
export type AssetId = z.infer<typeof AssetIdSchema>;

/** A saved profile's ID (the user's own), `prf_` + 10 base32 characters. */
export const ProfileIdSchema = z.templateLiteral([`${ID_PREFIXES.profile}_`, RANDOM_PART]);
/** A saved profile's ID, `prf_…`. */
export type ProfileId = z.infer<typeof ProfileIdSchema>;

/** A saved prompt or negative preset's ID, `pre_` + 10 base32 characters. */
export const PresetIdSchema = z.templateLiteral([`${ID_PREFIXES.preset}_`, RANDOM_PART]);
/** A saved preset's ID, `pre_…`. */
export type PresetId = z.infer<typeof PresetIdSchema>;

/** A call to the local LLM on the GPU lane, `llm_` + 10 base32 characters; the SPA picks it, so ✦ knows its own task. */
export const LlmTaskIdSchema = z.templateLiteral([`${ID_PREFIXES.llmTask}_`, RANDOM_PART]);
/** An LLM task's ID, `llm_…`. */
export type LlmTaskId = z.infer<typeof LlmTaskIdSchema>;

/** A lowercase hex sha256 digest: frame keys and the hashes of refs, LoRAs and files. */
export const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

/** The longest slug (`SlugSchema`). */
export const SLUG_MAX = 64;

/** The names Windows keeps for devices: a folder of that name cannot be made (`con`, `prn`, `aux`, `nul`, `com1`–`com9`, `lpt1`–`lpt9`). */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

/** Whether `name` is a name Windows keeps for a device; the one reserved list of project slugs and workspace folders. */
export const isWindowsDeviceName = (name: string): boolean => DEVICE_NAME.test(name.toLowerCase());

/**
 * A slug for projects and threads (`red-scarf`): lowercase words joined by single hyphens. It is a project's folder name, so a
 * Windows device name (`con`) is refused: a project slugged so could never write a frame.
 */
export const SlugSchema = z
  .string()
  .max(SLUG_MAX)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .refine((slug) => !isWindowsDeviceName(slug), { message: 'A Windows device name is no slug' });

/** A UTC ISO-8601 timestamp with milliseconds, as the `Clock` port gives it. */
export const TimestampSchema = z.iso.datetime({ precision: 3 });
