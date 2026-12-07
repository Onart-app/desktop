import { variantLabel } from '../../shared/lib/index.ts';

import type { ModelsContext, VariantFacts } from './model-files-types.ts';
import type { ModelFileInfo } from '@onart/contracts';

/** The files of one role of a target, in the manifest's order; never empty. */
export type RoleFiles = readonly [ModelFileInfo, ...ModelFileInfo[]];

/**
 * The file of a role the model loads: the configured variant (`ctx.variants`) when the listing still has it, else the one the studio loads on its own — the listing's `chosen`
 * flag (the fit pick, the same function the catalog's «Встановити», the row's `installed` and the next job use; the page must not call a model whole on another file than they do),
 * else the manifest's default; a stale id counts as none.
 */
export function chosenOf(target: string, files: RoleFiles, ctx: ModelsContext): ModelFileInfo {
  const [first] = files;
  const id = ctx.variants?.[target]?.[first.role];
  const pick = (test: (file: ModelFileInfo) => boolean): ModelFileInfo | undefined =>
    files.find(test);
  return (
    pick((file) => id !== undefined && file.variant?.id === id) ??
    pick((file) => file.variant?.chosen === true) ??
    pick((file) => file.variant?.default === true) ??
    first
  );
}

/** What a file is among the variants of its role, for its row; null for a file with no variants. `chosen` is the file the role loads. */
export function variantFactsOf(file: ModelFileInfo, chosen: ModelFileInfo): VariantFacts | null {
  const { variant } = file;
  if (variant === undefined) {
    return null;
  }
  return {
    label: variantLabel(variant),
    chosen: file === chosen,
    // a studio that does not say (older than the crown) crowns the manifest's default
    recommended: variant.recommended ?? variant.default,
    ...(variant.fit === undefined ? {} : { fit: variant.fit }),
    unsupported: variant.unsupported === true,
  };
}

/** Groups a target's files by role, in the order the listing gives them (a role's variants stay in the manifest's order). */
export function byRole(files: readonly ModelFileInfo[]): RoleFiles[] {
  const roles = new Map<string, RoleFiles>();
  for (const file of files) {
    const same = roles.get(file.role);
    roles.set(file.role, same === undefined ? [file] : [...same, file]);
  }
  return [...roles.values()];
}

/** Where a file that is here lies in a root the studio writes (what `models.deleteFile` names); null for any other file, a read-only root's included. */
export function placeOf(file: ModelFileInfo): { root: string; path: string } | null {
  return file.status.state === 'present' && !file.status.readOnly
    ? { root: file.status.root, path: `${file.folder}/${file.name}` }
    : null;
}
