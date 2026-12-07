import { heldKindOf, roleVariant, variantFileName } from '@onart/contracts';
import { POSTPROCESS_MODELS } from '@onart/infra';

import { holdsWhole } from './model-presence.ts';

import type { Manifest, ModelId } from '@onart/contracts';
import type {
  MissingFiles,
  MissingModelFile,
  ModelFiles,
  ModelRoot,
  PostProcessModelSource,
} from '@onart/core';

/** What {@link makeMissingFiles} looks through. */
export interface MissingFilesDeps {
  /** The read-only locator over a model root (`makeModelFiles().locate`): one `stat`, no hashing. */
  locate: ModelFiles['locate'];
  /** The model roots in the engine's search order, read at each submit (`paths.models` is live). */
  roots: () => readonly ModelRoot[];
  /** The registry's manifest of a model; unknown models have nothing to miss. */
  manifestOf: (model: ModelId) => Manifest | undefined;
  /** The post-processing procedures' own model files (default: the studio's list); a procedure's kind asked as the model finds its file here. */
  procedures?: () => readonly PostProcessModelSource[];
}

/**
 * The cheap submit guard: which of a job's chosen model files are not on disk whole. The first root that holds
 * a file of that name decides, as the engine loads the first copy it finds: right size means present, any other size is
 * a damaged copy that counts as missing (hashing is the catalog's job, not the submit's). A role the manifest does not
 * list is ignored. A post-processing procedure's kind asked as the model checks the procedure's file (its list is the
 * studio's, not a manifest's) and reports it with the kind as the role and no variant.
 */
export const makeMissingFiles = ({
  locate,
  roots,
  manifestOf,
  procedures = () => POSTPROCESS_MODELS,
}: MissingFilesDeps): MissingFiles => {
  /** Whether the first root holding the file has it whole (`bytes` long): `holdsWhole` is the one rule. */
  const isWhole = (folder: string, name: string, bytes: number): Promise<boolean> =>
    holdsWhole(locate, roots(), { folder, name, bytes });
  const procedureFile = async (model: ModelId): Promise<MissingModelFile[]> => {
    const procedure = procedures().find(({ kind }) => kind === heldKindOf(model));
    const placed = procedure?.source ?? procedure?.local;
    if (procedure === undefined || placed === undefined) {
      return [];
    }
    const { folder, bytes } = placed;
    return (await isWhole(folder, procedure.file, bytes))
      ? []
      : [{ role: procedure.kind, name: procedure.file }];
  };
  return async (model, files) => {
    const manifest = manifestOf(model);
    if (manifest === undefined) {
      return procedureFile(model);
    }
    const missing: MissingModelFile[] = [];
    for (const [role, chosen] of Object.entries(files)) {
      const entry = manifest.sources?.[role];
      if (entry === undefined) {
        continue;
      }
      const variant = roleVariant(manifest, role, chosen.variant);
      const name = variantFileName(variant);
      if (!(await isWhole(entry.folder, name, variant.bytes))) {
        missing.push({ role, variant: variant.id, name });
      }
    }
    return missing;
  };
};
