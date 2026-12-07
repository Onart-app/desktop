import type { LoraHeader, LoraTensor } from './header.ts';
import type { LoraCompatibility, LoraMatch, Manifest } from '@onart/contracts';

/** What the catalog got from a file: its header, or one human line on why it has none. */
export type HeaderRead = { readonly header: LoraHeader } | { readonly error: string };

/** How a file relates to a model, with one human line when it is not simply compatible. */
export interface Verdict {
  readonly compatibility: LoraCompatibility;
  readonly reason?: string;
}

const compatible: Verdict = { compatibility: 'compatible' };
const incompatible = (reason: string): Verdict => ({ compatibility: 'incompatible', reason });
const unknown = (reason: string): Verdict => ({ compatibility: 'unknown', reason });

/** The first numeric path segment of a key: the block index (`transformer_blocks.12.attn…`). */
const blockIndexOf = (key: string): number | undefined => {
  const found = /(?:^|\.)(\d+)(?:\.|$)/.exec(key)?.[1];
  return found === undefined ? undefined : Number(found);
};

const metadataAgrees = (
  accepted: Readonly<Record<string, readonly string[]>>,
  metadata: Readonly<Record<string, string>>,
): boolean =>
  Object.entries(accepted).some(([name, values]) => {
    const found = metadata[name];
    return found !== undefined && values.includes(found);
  });

/** What a check settles: a final verdict, or `undefined` to go on to the next check. */
type Check = Verdict | undefined;

/** `forbidKeys` and `keys`: does the file's tensor naming belong to this architecture? */
function checkNames(tensors: readonly LoraTensor[], match: LoraMatch, label: string): Check {
  const forbidden = match.forbidKeys
    ?.map((source) => new RegExp(source))
    .map((pattern) => tensors.find((tensor) => pattern.test(tensor.key)))
    .find((tensor) => tensor !== undefined);
  if (forbidden !== undefined) {
    return incompatible(`Looks made for another model (tensor ${forbidden.key})`);
  }
  const patterns = match.keys.map((source) => new RegExp(source));
  return patterns.some((pattern) => !tensors.some((tensor) => pattern.test(tensor.key)))
    ? incompatible(`Its tensors are not named like ${label}'s`)
    : undefined;
}

/** `blocks`: among the tensors of the first `keys` pattern, no block index may reach it. */
function checkBlocks(tensors: readonly LoraTensor[], match: LoraMatch, label: string): Check {
  const first = match.keys[0];
  if (match.blocks === undefined || first === undefined) {
    return undefined;
  }
  const pattern = new RegExp(first);
  const indices = tensors
    .filter((tensor) => pattern.test(tensor.key))
    .map((tensor) => blockIndexOf(tensor.key))
    .filter((index) => index !== undefined);
  const reaches = indices.length === 0 ? 0 : Math.max(...indices) + 1;
  return reaches > match.blocks
    ? incompatible(
        `Made for a model with ${String(reaches)} blocks; ${label} has ${String(match.blocks)}`,
      )
    : undefined;
}

/** `inDim`: a verdict from the first matching tensor's width; `unknown` when none can be read. */
function checkInDim(read: LoraHeader, match: LoraMatch, label: string): Verdict {
  if (match.inDim === undefined) {
    return match.generic === true
      ? unknown(`It is a LoRA, but it cannot be confirmed to fit ${label}`)
      : compatible;
  }
  const inDim = new RegExp(match.inDim.key);
  const probe = read.tensors.find((tensor) => inDim.test(tensor.key));
  if (probe === undefined) {
    return match.metadata !== undefined && metadataAgrees(match.metadata, read.metadata)
      ? compatible
      : unknown(`Cannot confirm it fits ${label} (no tensor to read its size from)`);
  }
  return probe.shape[1] === match.inDim.dim
    ? compatible
    : incompatible(
        `Its input size is ${String(probe.shape[1])}; ${label} needs ${String(match.inDim.dim)}`,
      );
}

/**
 * The revision of {@link judgeLora}'s logic. Hub verdicts are kept across restarts and keyed by it: bump it whenever a
 * change to the judging could give another verdict for the same header, so every kept verdict is judged again.
 */
export const JUDGE_REVISION = 3;

/**
 * Judges a file against a model by the manifest's `loras.match`. Order:

 * 1. a model without a `loras` block takes none: `incompatible`;
 * 2. no readable header: `unknown`;
 * 3. a `forbidKeys` hit or a `keys` pattern with no tensor: `incompatible` (another
 *    architecture);
 * 4. `blocks`: among the tensors of the first `keys` pattern, no block index may reach
 *    `blocks` (a LoRA may train a subset of the blocks, so fewer is fine): else `incompatible`;
 * 5. `inDim`: the first tensor (sorted keys) matching `inDim.key` must have `shape[1] === dim`:
 *    else `incompatible`; when no tensor matches it cannot be checked, and header metadata
 *    decides as a tiebreaker (an accepted value → `compatible`, else `unknown`);
 * 6. everything that could be checked passed: `compatible`; with `generic` the patterns only recognise a LoRA, so `unknown`.

 * A `derived` block (read from the model's own file) only ever refines: whatever it would refuse reads `unknown` instead.

 * Metadata never makes a file incompatible: many trainers write it wrong or not at all.
 */
export function judgeLora(read: HeaderRead, manifest: Manifest): Verdict {
  const block = manifest.loras;
  if (block === undefined) {
    return incompatible(`${manifest.label} takes no LoRAs`);
  }
  if ('error' in read) {
    return unknown(read.error);
  }
  const { label } = manifest;
  const verdict =
    checkNames(read.header.tensors, block.match, label) ??
    checkBlocks(read.header.tensors, block.match, label) ??
    checkInDim(read.header, block.match, label);
  return block.match.derived === true && verdict.compatibility === 'incompatible'
    ? unknown(`It is a LoRA, but it does not read as made for ${label}`)
    : verdict;
}
