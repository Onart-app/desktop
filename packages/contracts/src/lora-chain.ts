import type { ComfyGraph } from './adapter-object-info.ts';
import type { ResolvedLora } from './resolved-job.ts';
import type { ModelOutput } from './template-bindings.ts';

/** A link to another node's output in ComfyUI's API format: `[nodeId, outputIndex]`. */
type ComfyLink = readonly [string, number];

/**
 * One loader per LoRA, chained from `from` (a MODEL output), the first at node id `firstId` and the rest counting up. A LoRA with
 * `encoder` set, when a `clip` output is given, gets `LoraLoader` (model and clip, both strengths the LoRA's); every other gets
 * `LoraLoaderModelOnly`. Adds the nodes to `graph` and returns the end of the chain: the links every consumer of the model (and of
 * the clip, when one was given) must read instead. Both the Qwen adapter and the template adapter build their LoRA chain with it.
 */
export function chainLoraNodes(
  graph: ComfyGraph,
  loras: readonly ResolvedLora[],
  from: { model: ComfyLink; clip?: ComfyLink },
  firstId: number,
): { model: ComfyLink; clip: ComfyLink | undefined } {
  let { model, clip } = from;
  loras.forEach((lora, index) => {
    const id = String(firstId + index);
    if (lora.encoder === true && clip !== undefined) {
      graph[id] = {
        class_type: 'LoraLoader',
        inputs: {
          model,
          clip,
          lora_name: lora.name,
          strength_model: lora.strength,
          strength_clip: lora.strength,
        },
      };
      clip = [id, 1];
    } else {
      graph[id] = {
        class_type: 'LoraLoaderModelOnly',
        inputs: { model, lora_name: lora.name, strength_model: lora.strength },
      };
    }
    model = [id, 0];
  });
  return { model, clip };
}

/** The model-only chain: {@link chainLoraNodes} from a MODEL output alone, returning the end of the model chain. */
export function chainLoras(
  graph: ComfyGraph,
  loras: readonly ResolvedLora[],
  from: ComfyLink,
  firstId: number,
): ComfyLink {
  return chainLoraNodes(graph, loras, { model: from }, firstId).model;
}

/** The first node id above every top-level id of the graph (a subgraph's inner node `a:b` counts as `a`). */
export function nextFreeId(graph: ComfyGraph): number {
  return Object.keys(graph).reduce((top, id) => Math.max(top, Number(id.split(':')[0]) + 1), 1);
}

/** Every input of the graph that reads output `at`, as the inputs object and the name to overwrite. */
function readersOf(graph: ComfyGraph, at: ModelOutput) {
  return Object.values(graph).flatMap((node) =>
    Object.entries(node.inputs).flatMap(([name, value]) =>
      Array.isArray(value) && value[0] === at.node && value[1] === at.output
        ? [{ inputs: node.inputs, name }]
        : [],
    ),
  );
}

/**
 * Splices the LoRA chain into a graph after the model output `at` names: every input that read that output reads the
 * end of the chain instead, and the chain reads the output itself. With `clip` (the loader's CLIP output), a LoRA carrying an encoder
 * half is spliced into the clip as well and every reader of the clip reads the chain's clip end. Does nothing for no LoRAs, so the
 * graph stays the entry's own. Mutates `graph`.
 */
export function spliceLoras(
  graph: ComfyGraph,
  at: ModelOutput,
  loras: readonly ResolvedLora[],
  clip?: ModelOutput,
): void {
  if (loras.length === 0) {
    return;
  }
  const modelReaders = readersOf(graph, at);
  const clipReaders = clip === undefined ? [] : readersOf(graph, clip);
  const end = chainLoraNodes(
    graph,
    loras,
    {
      model: [at.node, at.output],
      ...(clip === undefined ? {} : { clip: [clip.node, clip.output] as const }),
    },
    nextFreeId(graph),
  );
  for (const { inputs, name } of modelReaders) {
    inputs[name] = end.model;
  }
  if (end.clip !== undefined) {
    for (const { inputs, name } of clipReaders) {
      inputs[name] = end.clip;
    }
  }
}
