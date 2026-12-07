import type { ModelsContext } from './model-files-view.ts';
import type { ModelFileInfo, ModelTargetFiles } from '@onart/contracts';

/** Test fixtures of the view specs: a `ModelsContext` with `extra` applied, and a listing with one file changed. */
export const ctx = (extra: Partial<ModelsContext> = {}): ModelsContext => ({
  names: { 'qwen-image-2.1': 'Qwen-Image 2.1' },
  failures: {},
  ...extra,
});

/**
 * The listing with `change` applied to one file: of a role with variants the one `variant` names, else the default one
 * (the chosen file of a studio that has picked nothing).
 */
export function with1(
  targets: ModelTargetFiles[],
  target: string,
  role: string | { role: string; variant: string },
  change: Partial<ModelFileInfo>,
): ModelTargetFiles[] {
  const { role: roleName, variant } =
    typeof role === 'string' ? { role, variant: undefined } : role;
  const isIt = (file: ModelFileInfo): boolean =>
    file.role === roleName &&
    (variant === undefined
      ? file.variant === undefined || file.variant.default
      : file.variant?.id === variant);
  return targets.map((one) =>
    one.id === target
      ? { ...one, files: one.files.map((file) => (isIt(file) ? { ...file, ...change } : file)) }
      : one,
  );
}
