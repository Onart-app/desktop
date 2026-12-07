import { DOOR_REFUSAL } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { MissingFiles } from './ports.ts';
import type { ModelId, ResolvedFiles } from '@onart/contracts';

/**
 * Looks for the chosen model files on disk and refuses when some are missing: a submit, a post-processing submit and
 * a load (`memory.load`, `system.load`) share it, so every generating door answers the same `CONFLICT`. `model` is a model
 * id, or a procedure's kind with `{}` for its files (a procedure's file is the studio's own list). Without `missingFiles` or
 * without files (a model with no `sources`) nothing is checked and the engine is the one to refuse a missing file.
 * @throws {AppError} `CONFLICT` with `details { reason: 'model-files', model, files: [{ role, variant?, name }] }`.
 */
export const refuseMissingModelFiles = async (
  missingFiles: MissingFiles | undefined,
  model: ModelId,
  files: ResolvedFiles | undefined,
): Promise<void> => {
  if (missingFiles === undefined || files === undefined) {
    return;
  }
  const missing = await missingFiles(model, files);
  if (missing.length > 0) {
    throw conflictRefusal(
      DOOR_REFUSAL.modelFiles,
      `The model files are not on disk: ${missing.map((file) => file.name).join(', ')}`,
      { model, files: missing.map((file) => ({ ...file })) },
    );
  }
};
