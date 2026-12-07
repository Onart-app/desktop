import { fitTier, llmContextSteps } from '@onart/contracts';

import type { GgufFacts } from '@onart/contracts';

// The memory a studio-run model needs: pure, from the header facts and the file sizes, so the fit
// word shows before anything is downloaded and no GPU is touched. It is a formula, not a measurement ([U] in the
// spec's risks: the GPU check measures one model and refines the constant).

const MIB = 1024 * 1024;
/** Compute buffers and the runtime's own overhead, on top of the weights and the KV cache. */
export const HEADROOM_MB = 512;
/** The KV cache is stored in f16: two bytes per element. */
const KV_ELEMENT_BYTES = 2;
/** Without a usable header, the KV cache is guessed at this share of the model's bytes per 8k of context. */
const KV_GUESS_SHARE_PER_8K = 0.1;
/** The context the guess above is made for. */
const KV_GUESS_CONTEXT = 8192;

/** What {@link estimateNeedMb} reads. */
export interface EstimateInput {
  /** The model file's bytes. */
  readonly modelBytes: number;
  /** The vision projector's bytes; 0 or absent without one. */
  readonly projectorBytes?: number;
  /** The model's header facts; absent when the header could not be read. */
  readonly facts?: GgufFacts | undefined;
  /** The context the server is started with. */
  readonly context: number;
  /** «Частково»: the share of the model's layers on the GPU, 0 to 1; absent is all of them. The projector stays on the GPU. */
  readonly gpuShare?: number | undefined;
}

const sum = (items: readonly number[]): number => items.reduce((total, item) => total + item, 0);

const biggest = (value: number | readonly number[] | undefined): number | undefined => {
  if (value === undefined) {
    return undefined;
  }
  return typeof value === 'number' ? value : Math.max(0, ...value);
};

/** The size of one attention head, from the embedding and the head count, when the file gives no key and value lengths. */
const headSizeOf = (facts: GgufFacts): number | undefined => {
  const heads = biggest(facts.headCount);
  return facts.embeddingLength === undefined || heads === undefined || heads === 0
    ? undefined
    : facts.embeddingLength / heads;
};

/**
 * Key-value heads summed over the layers that hold a cache. A per-layer `head_count_kv` already says which layers hold
 * one (zeros for the others); a single number holds for all layers, of which only one in `full_attention_interval` keeps
 * a cache (Qwen3.5: 8 of 32), else all `block_count` (Gemma's sliding layers counted full: the safe side).
 */
const cachedHeads = (facts: GgufFacts): number | undefined => {
  if (facts.headCountKv === undefined) {
    return undefined;
  }
  if (typeof facts.headCountKv !== 'number') {
    return sum(facts.headCountKv);
  }
  if (facts.blockCount === undefined) {
    return undefined;
  }
  const interval = facts.fullAttentionInterval ?? 0;
  const layers = interval > 0 ? Math.ceil(facts.blockCount / interval) : facts.blockCount;
  return layers * facts.headCountKv;
};

/**
 * The KV cache's bytes for `context` tokens, or `undefined` when the facts lack what the formula needs. Per token and
 * cached head: `(key_length + value_length) × 2 B`; `key_length` and `value_length` fall back to the head size.
 */
const kvBytes = (facts: GgufFacts | undefined, context: number): number | undefined => {
  if (facts === undefined) {
    return undefined;
  }
  const heads = cachedHeads(facts);
  const headSize = headSizeOf(facts);
  const keyLength = facts.keyLength ?? headSize;
  const valueLength = facts.valueLength ?? headSize;
  if (heads === undefined || keyLength === undefined || valueLength === undefined) {
    return undefined;
  }
  return heads * (keyLength + valueLength) * KV_ELEMENT_BYTES * context;
};

/**
 * The memory a model needs on the GPU at `context`, in MiB, rounded up: `model + projector + KV(context) + 512 MiB`. Without a usable header the KV cache is guessed at a tenth of the model's bytes per 8k of context.
 * Qwen3.5-4B Q6_K with its projector at 8k comes to about 4.7 GiB (measured about 3.9 GB without the projector).
 * With `gpuShare` (the layers put on the card) the model's weights and its cache count by that share; the projector and the headroom stay whole.
 */
export function estimateNeedMb(input: EstimateInput): number {
  const share = Math.min(Math.max(input.gpuShare ?? 1, 0), 1);
  const kv =
    kvBytes(input.facts, input.context) ??
    input.modelBytes * KV_GUESS_SHARE_PER_8K * (input.context / KV_GUESS_CONTEXT);
  return (
    Math.ceil(((input.modelBytes + kv) * share + (input.projectorBytes ?? 0)) / MIB) + HEADROOM_MB
  );
}

/** What {@link offeredContexts} judges: the model and the PC, and the context in force. */
export interface OfferedContextsInput extends Omit<EstimateInput, 'context'> {
  /** The context in force: it stays on offer so the card's slider always rests on it. */
  readonly current: number;
  readonly gpuTotalMb: number | null | undefined;
  readonly ramTotalMb: number | null | undefined;
}

/**
 * The context sizes to offer a model: the ladder up to its own length (`llmContextSteps`), each step judged by the one fit
 * rule (`fitTier` over {@link estimateNeedMb}), and those that fit neither the GPU nor the GPU and RAM together left out.
 * The smallest step and the one in force stay, whatever the fit says, so there is always something to rest on.
 */
export function offeredContexts(input: OfferedContextsInput): number[] {
  const { current, gpuTotalMb, ramTotalMb, ...model } = input;
  const steps = llmContextSteps(input.facts?.contextLength);
  const offered = steps.filter(
    (context, at) =>
      at === 0 ||
      context === current ||
      fitTier({ needMb: estimateNeedMb({ ...model, context }), gpuTotalMb, ramTotalMb }) !== 'none',
  );
  return offered.includes(current) ? offered : [...offered, current].toSorted((a, b) => a - b);
}
