import { z } from 'zod';

/**
 * Why the studio refuses a folder typed into the «Теки» settings (`settings.set` `paths.*`) or given
 * to `gallery.move`: the `details.reason` of that `INVALID_INPUT`. The SPA words each
 * reason itself; the server's English message is for the CLI and agents.
 * - `system-drive`: the folder is on the system drive.
 * - `no-drive`: the drive letter does not exist on this PC.
 * - `not-local`: not a drive path of this PC (a network or WSL path).
 * - `inside`: the folder lies in `what` (a folder the studio keeps for something else).
 * - `holds`: the folder would hold `what`.
 * - `drive-root`: a whole drive, which the engine cannot take.
 * - `occupied`: the target already holds a different file (gallery move only).
 * - `not-a-folder`: the path, or a folder above it, is a file (a workspace's place).
 */
export const PATH_REFUSAL_REASONS = [
  'system-drive',
  'no-drive',
  'not-local',
  'inside',
  'holds',
  'drive-root',
  'occupied',
  'not-a-folder',
] as const;
/** Why a folder is refused. */
export type PathRefusalReason = (typeof PATH_REFUSAL_REASONS)[number];

/**
 * What a folder lies in or holds (`inside` / `holds`): the studio's model folders, Comfy Desktop's
 * (never written), the engine's, the gallery, a service folder of the data dir, the data dir itself or the install folder (`program`).
 */
export const PATH_REFUSAL_WHATS = [
  'models',
  'desktop-models',
  'engine',
  'gallery',
  'service',
  'data',
  'program',
] as const;
/** What a refused folder lies in or holds. */
export type PathRefusalWhat = (typeof PATH_REFUSAL_WHATS)[number];

/**
 * The `details` of a refused folder: `key` is the input it concerns (`paths.gallery`, `paths.models`,
 * `paths.engine`, or `to` of `gallery.move`), `reason` says why and `what` (only for `inside` and
 * `holds`) names the other folder.
 */
export const PathRefusalDetailsSchema = z.object({
  key: z.string(),
  reason: z.enum(PATH_REFUSAL_REASONS),
  what: z.enum(PATH_REFUSAL_WHATS).optional(),
});
/** The `details` of a refused folder. */
export type PathRefusalDetails = z.infer<typeof PathRefusalDetailsSchema>;

/** The typed half of a refusal: what a policy returns beside its English message. */
export interface PathRefusalKind {
  readonly reason: PathRefusalReason;
  readonly what?: PathRefusalWhat | undefined;
}
