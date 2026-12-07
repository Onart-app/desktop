import { w } from '../../shared/i18n/index.ts';
import { wordOfRole } from './role-look.ts';

import type { MemoryPart, MemoryPartKey } from '@onart/contracts';

// The names of the memory window's rows: each row says what the part is.

/** A weight file's extension, which a row's name leaves to the tooltip. */
const WEIGHT_EXTENSION = /\.(safetensors|gguf|ckpt|pth|pt|bin|onnx)$/i;

/** What stands between what a row's part does and the model it is of. */
const NAME_JOIN = ' · ';

/** The name a part is shown by: its own, or «Модель іншого боку» where the other side keeps it. */
export const shownName = (part: Pick<MemoryPart, 'name'>): string =>
  part.name ?? w().common.otherSideModel;

/** A name without its repository path and its weight file's extension. */
function plainName(name: string): string {
  return name.replace(/^.*[\\/]/, '').replace(WEIGHT_EXTENSION, '');
}

/**
 * A part's name on its row: the diffusion model by its name («Qwen-Image 2.1»), the language model by its name without the repo
 * path and the extension («gemma-4-12b-it-Q6_K»), a part of a model by its role, a helper model's part by its role and the model's
 * catalog name («Вирізка фону · FeyNobg»). The file is the tooltip's first line.
 */
export function nameOf(part: MemoryPart): string {
  const role = wordOfRole(part.role);
  if (role !== undefined) {
    // a part no model owns is a helper model's (an upscaler, a cut-out): its row says what it does and which model does it
    const model = part.models.length === 0 && part.name !== null ? plainName(part.name) : '';
    return model === '' || model === role ? role : `${role}${NAME_JOIN}${model}`;
  }
  return plainName(shownName(part));
}

/** The model a part belongs to, for the suffix of a name that two rows share: its diffusion part's name, else its own. */
function modelNameOf(part: MemoryPart, all: readonly MemoryPart[]): string {
  const owner = all.find(
    (other) =>
      other.role === 'diffusion' &&
      other.key !== part.key &&
      other.models.some((model) => part.models.includes(model)),
  );
  return plainName(shownName(owner ?? part));
}

/**
 * The names of a group's rows: each by `nameOf`, and where two rows of the group would read the same, each adds its model
 * («VAE · Z-Image»). `all` is every part of the status, so a part finds the model it belongs to.
 */
export function namesOf(
  parts: readonly MemoryPart[],
  all: readonly MemoryPart[],
): Map<MemoryPartKey, string> {
  const names = new Map(parts.map((part) => [part.key, nameOf(part)]));
  const counts = new Map<string, number>();
  for (const name of names.values()) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const part of parts) {
    const name = names.get(part.key) ?? '';
    const model = modelNameOf(part, all);
    if ((counts.get(name) ?? 0) > 1 && model !== name && !name.endsWith(`${NAME_JOIN}${model}`)) {
      names.set(part.key, `${name}${NAME_JOIN}${model}`);
    }
  }
  return names;
}
