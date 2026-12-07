import { z } from 'zod';

import { PATH_REFUSAL_WHATS } from './path-refusal.ts';

/**
 * Input of `settings.dataFolderCheck`: the folder the user typed or picked for
 * the app's data. The path is only a pointer: it is judged here and judged again by the shell's main
 * process before it writes anything. The server resolves it, so any spelling a Windows path takes is
 * accepted and a bad one is a refusal (`not-local`), not an `INVALID_INPUT`.
 */
export const DataFolderCheckInputSchema = z.strictObject({
  path: z.string().trim().min(1).max(1024),
  /** `path` is the app's root, not its data folder: the folder judged is `<path>\data` and the verdict names it. */
  root: z.boolean().optional(),
});
/** Input of `settings.dataFolderCheck`. */
export type DataFolderCheckInput = z.input<typeof DataFolderCheckInputSchema>;

/**
 * Why a folder may not become the data folder:
 * - `not-local`: not a drive path of this PC (a network or WSL path, or a relative one).
 * - `no-drive`: the drive letter does not exist on this PC.
 * - `system-drive`: the folder is on the system drive.
 * - `drive-root`: a whole drive.
 * - `inside`: the folder lies in `what` (the models, the engine, the gallery, or the data folder in force).
 * - `holds`: the folder would hold `what` (the models, the engine, the gallery or the data folder in force).
 * - `not-writable`: the studio cannot write there.
 * - `same`: it is the data folder in force.
 * - `in-use`: another live studio has it open (`run/studio.pid`).
 * - `database-newer`: it holds a studio database written by a newer Onart.
 * - `unreadable`: it holds a `studio.db` that cannot be read.
 * - `foreign`: it is not empty and is not an Onart data folder.
 * - `anonymous`: an anonymous session lives; the data folder stays until it ends.
 */
export const DATA_FOLDER_REFUSAL_REASONS = [
  'not-local',
  'no-drive',
  'system-drive',
  'drive-root',
  'inside',
  'holds',
  'not-writable',
  'same',
  'in-use',
  'database-newer',
  'unreadable',
  'foreign',
  'anonymous',
] as const;
/** Why a folder may not become the data folder. */
export type DataFolderRefusalReason = (typeof DATA_FOLDER_REFUSAL_REASONS)[number];

/**
 * The verdict on a folder (`settings.dataFolderCheck`). `ok` with `kind: 'empty'`: the
 * folder is missing or empty and the studio starts from scratch there. `kind: 'onart'`: it is an Onart
 * data folder; `projects` and `frames` are read from its `studio.db` without changing it. `kind: 'refused'` (`ok: false`):
 * the folder may not be used, with a typed `reason` the SPA words itself, `what` for `inside` / `holds`, and one English
 * line for agents and logs. `path` is the folder as the server resolved it.
 */
export const DataFolderVerdictSchema = z.discriminatedUnion('kind', [
  z.object({ ok: z.literal(true), path: z.string(), kind: z.literal('empty') }),
  z.object({
    ok: z.literal(true),
    path: z.string(),
    kind: z.literal('onart'),
    projects: z.int().min(0),
    frames: z.int().min(0),
  }),
  z.object({
    ok: z.literal(false),
    kind: z.literal('refused'),
    path: z.string(),
    reason: z.enum(DATA_FOLDER_REFUSAL_REASONS),
    what: z.enum(PATH_REFUSAL_WHATS).optional(),
    message: z.string(),
  }),
]);
/** The verdict on a folder. */
export type DataFolderVerdict = z.infer<typeof DataFolderVerdictSchema>;
