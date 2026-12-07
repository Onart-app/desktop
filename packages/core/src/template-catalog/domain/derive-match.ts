import { holdsOwnWeights, normalizeLoraKey } from '@onart/contracts';

import { readSafetensorsHeader } from '../../loras/index.ts';
import { GENERIC_LORA_KEYS } from './entry-build.ts';

import type { LoraMatch, Manifest, TemplateEntry } from '@onart/contracts';

/** The tensor names a checkpoint puts before the diffusion model's own key path. */
const CHECKPOINT_PREFIX = 'model.diffusion_model.';

/** A weight matrix of the file: its key as `normalizeLoraKey` writes it, and its shape. */
interface Weight {
  readonly key: string;
  readonly shape: readonly number[];
}

/** The 2-D `.weight` tensors of a safetensors header, sorted by key. */
function weightsOf(raw: unknown): Weight[] {
  const found: Weight[] = [];
  for (const { key: name, shape } of readSafetensorsHeader(raw)?.tensors ?? []) {
    if (name.endsWith('.weight') && shape.length === 2) {
      const bare = name.startsWith(CHECKPOINT_PREFIX) ? name.slice('model.'.length) : name;
      found.push({ key: normalizeLoraKey(bare), shape });
    }
  }
  return found.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** The blocks of the file: container name (`transformer_blocks`, `double_blocks`, `layers`) → how many it holds (highest index + 1). */
function containersOf(weights: readonly Weight[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { key } of weights) {
    const found = /^(\w+)\.(\d+)\./.exec(key);
    if (found?.[1] !== undefined && found[2] !== undefined) {
      counts.set(found[1], Math.max(counts.get(found[1]) ?? 0, Number(found[2]) + 1));
    }
  }
  return new Map([...counts].filter(([, count]) => count >= 2));
}

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** The attention's input projection of the first block of `container` (`attn.to_q`, `img_attn.qkv`): the key pattern of a LoRA's A tensor for it and the width it reads. */
function attentionOf(
  weights: readonly Weight[],
  container: string,
): { key: string; dim: number } | undefined {
  const first = weights.find(
    (weight) =>
      weight.key.startsWith(`${container}.0.`) &&
      /\.(to_q|q_proj|qkv|to_qkv|wq)\.weight$/.test(weight.key),
  );
  const dim = first?.shape[1];
  if (first === undefined || dim === undefined || dim <= 0) {
    return undefined;
  }
  const path = first.key
    .slice(0, -'.weight'.length)
    .split('.')
    .map((part) => (/^\d+$/.test(part) ? String.raw`\d+` : escaped(part)))
    .join(String.raw`\.`);
  return { key: String.raw`^${path}\.(lora_A|lora_down|lora\.down)\.`, dim };
}

/**
 * The LoRA match block of a model, read from the JSON header of its own diffusion file (key prefixes, block count, the attention's
 * width), or `undefined` when the header holds no run of numbered blocks to read. The block is `derived`: a file that fits all of
 * it is compatible, one that does not stays unknown, because a pattern read from one naming never says another naming is wrong.
 */
export function deriveLoraMatch(header: unknown): LoraMatch | undefined {
  const weights = weightsOf(header);
  const containers = containersOf(weights);
  const largest = [...containers].sort((a, b) => b[1] - a[1])[0];
  if (largest === undefined) {
    return undefined;
  }
  const names = [...containers.keys()].sort();
  const attention = attentionOf(weights, largest[0]);
  return {
    keys: [String.raw`^(${names.map(escaped).join('|')})\.\d+\.`, ...GENERIC_LORA_KEYS],
    blocks: largest[1],
    ...(attention === undefined ? {} : { inDim: attention }),
    derived: true,
  };
}

/** The source role that holds a model's own weights (the diffusion or checkpoint file), whose file a LoRA is made for. */
export function weightsRoleOf(manifest: Manifest): string | undefined {
  return Object.keys(manifest.sources ?? {}).find((role) =>
    holdsOwnWeights(manifest.catalog?.roles, role),
  );
}

/**
 * The entry with the block read from its installed file in place of its generic one. A hand-read block (no `generic`), an entry with
 * no LoRA block and one with nothing read yet stay as they are. `from` is the blocks read so far by variant id of the weights role:
 * the default variant's first, else the first that was read.
 */
export function withDerivedMatch(
  entry: TemplateEntry,
  from: Readonly<Record<string, LoraMatch>> | undefined,
): TemplateEntry {
  const { manifest } = entry;
  const { loras } = manifest;
  if (loras?.match.generic !== true || from === undefined) {
    return entry;
  }
  const role = weightsRoleOf(manifest);
  const fallback = role === undefined ? undefined : manifest.sources?.[role]?.default;
  const match = (fallback === undefined ? undefined : from[fallback]) ?? Object.values(from)[0];
  return match === undefined
    ? entry
    : { ...entry, manifest: { ...manifest, loras: { ...loras, match } } };
}
