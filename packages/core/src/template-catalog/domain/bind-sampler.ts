/**
 * The sampler paths the binder knows: `KSampler`, `KSamplerAdvanced`, `SamplerCustom` and
 * `SamplerCustomAdvanced` with the nodes they take their seed, steps, cfg, sampler name, scheduler and conditioning from, and the
 * latent source of the size.

 * - The nodes a custom sampler reads are walked by what they hold, never by class: the noise by `noise_seed`, the sigmas by `steps`
 *   and `scheduler`, the sampler by `sampler_name`, the guider by its `positive` / `conditioning` / `cond1`, `negative` and `cfg` /
 *   `cfg_conds`. A node of another class that holds none of them stays a fixed node and binds nothing: no `steps` is a model with a
 *   fixed step count, no `sampler_name` a model with a fixed sampler.
 * - The sampler fed by a latent source carries the bindings, whatever LATENT-to-LATENT nodes (a batch, a repeat) sit between; a
 *   sampler downstream of another sampler keeps the template's values, and its encoders take the same prompt. A sampler whose latent
 *   a node makes from a picture (`pixels` in, a latent out, no latent in) is fed all the same: the picture is where the size comes from.
 * - Of two samplers that each start on a latent source, the job's is the one the other feeds into (a helper picture made by a model
 *   of its own, a depth map); the helper stays in the graph with the template's values, and only when its conditioning ends at the
 *   same text encoders as the job's sampler (through the nodes that pass a prompt on): one with an encoder of its own would be
 *   drawn from the template's sample prompt. Two that each feed the output on their own, or a helper with an encoder of its own,
 *   are refused (`two-samplers`).
 * - `KSamplerAdvanced` samplers chained one after another (a base and a refiner) are one path: the sampler fed by the source carries
 *   the bindings, the later ones keep the template's values.
 * - `BasicGuider` (FLUX.2) has no negative; its guidance sits on the `FluxGuidance` node in front of it, when there is one.
 */
import { SAMPLERS, isEmptyLatent } from './allow.ts';
import { conditioningInput, hasOwnText, inputsOf, isLink, stop } from './bind-read.ts';

import type { ComfyGraph, TemplateSlot } from '@onart/contracts';
import type { At, InputSpecOf, Node, Reader } from './bind-read.ts';

/** The inputs the sampler path carries, as bindings, and where the conditioning and the latent come from. */
export interface Sampling {
  /** Absent when the noise holds no seed (`DisableNoise`): the model takes no seed. */
  readonly seed: TemplateSlot | undefined;
  /** Absent when no input of the schedule holds a step count (`ManualSigmas`): the count is the template's. */
  readonly steps: TemplateSlot | undefined;
  /** The step count the template fixes when {@link steps} is absent; the sigmas it lists less one. */
  readonly fixedSteps: number;
  readonly cfg: TemplateSlot | undefined;
  /** Absent when the sampler is a node that holds no name (`SamplerLCM`). */
  readonly sampler: TemplateSlot | undefined;
  readonly scheduler: TemplateSlot | undefined;
  /** The node whose `positive` / `negative` link starts the text trace, and the names of those inputs (no negative: none). */
  readonly text: { at: At; positive: string; negative: string | undefined };
  /** The latent source that sets the size; absent when the sampler starts on the latent of a picture ({@link Sampling.fed}). */
  readonly latent: At | undefined;
  /** The node that makes the sampler's latent from a picture (`VAEEncode`, `InpaintModelConditioning`): its `pixels` input takes the picture. */
  readonly fed: At | undefined;
  /** The sampler the latent source feeds: where a start image lands. */
  readonly samplerAt: At;
  /** The node that gives the sigmas, when the sampler takes them: it may carry a width and a height of its own. */
  readonly schedule: At | undefined;
  /** Every other sampler on the path (a refiner, a later pass): their text inputs carry the same prompt. */
  readonly followers: readonly At[];
}

/** The conditioning inputs a guider reads, in the order the first linked one is the positive. */
export const POSITIVE_INPUTS = ['positive', 'conditioning', 'cond1'];

/** The inputs of a guider that hold the cfg, in the order the first present one is bound. */
const CFG_INPUTS = ['cfg', 'cfg_conds'];

/** The conditioning node that carries the guidance of a path with no cfg. */
const GUIDANCE = 'FluxGuidance';

/** The slot of a plain-valued input that may be absent (the node then holds none); a link there is refused. */
function optionalSlot(read: Reader, at: At, input: string): TemplateSlot | undefined {
  return input in at.node.inputs ? read.slot(at, input) : undefined;
}

/** The steps a schedule fixes when it holds no step count: the values of a `sigmas` list less one, else one. */
function fixedStepsOf(schedule: At): number {
  const list = schedule.node.inputs.sigmas;
  return typeof list === 'string' ? Math.max(1, list.split(',').length - 1) : 1;
}

/** The sigma schedule of a custom sampler: steps and a scheduler name where the node holds them. */
function sigmas(
  read: Reader,
  sampler: At,
): Pick<Sampling, 'steps' | 'fixedSteps' | 'scheduler' | 'schedule'> {
  const schedule = read.upstream(sampler, 'sigmas');
  const steps = optionalSlot(read, schedule, 'steps');
  return {
    steps,
    fixedSteps: steps === undefined ? fixedStepsOf(schedule) : 0,
    scheduler: optionalSlot(read, schedule, 'scheduler'),
    schedule,
  };
}

/** `KSampler` and `KSamplerAdvanced`: everything sits on the one node. */
function ksampler(read: Reader, at: At, source: Source): Omit<Sampling, 'followers'> {
  return {
    seed: read.slot(at, at.node.class_type === 'KSamplerAdvanced' ? 'noise_seed' : 'seed'),
    steps: read.slot(at, 'steps'),
    fixedSteps: 0,
    cfg: read.slot(at, 'cfg'),
    sampler: read.slot(at, 'sampler_name'),
    scheduler: read.slot(at, 'scheduler'),
    text: { at, positive: 'positive', negative: 'negative' },
    schedule: undefined,
    ...source,
    samplerAt: at,
  };
}

/** `SamplerCustom`: seed and cfg on the node, sampler and sigmas upstream. */
function samplerCustom(read: Reader, at: At, source: Source): Omit<Sampling, 'followers'> {
  const select = read.upstream(at, 'sampler');
  return {
    seed: read.slot(at, 'noise_seed'),
    cfg: read.slot(at, 'cfg'),
    sampler: optionalSlot(read, select, 'sampler_name'),
    ...sigmas(read, at),
    text: { at, positive: 'positive', negative: 'negative' },
    ...source,
    samplerAt: at,
  };
}

/** Whether a node of the cut graph is where a latent starts: an `Empty*Latent*`, or with the node list any node that makes one from a size alone. */
function isLatentSource(read: Reader, node: Node): boolean {
  if (isEmptyLatent(node.class_type)) {
    return true;
  }
  const spec = read.specs?.[node.class_type];
  return (
    spec !== undefined &&
    spec.output.includes('LATENT') &&
    !inputsOf(read.specs, node.class_type).some(([, [type]]) => type === 'LATENT') &&
    'width' in node.inputs &&
    'height' in node.inputs
  );
}

/** Where a sampler's latent starts: a node that sets the size, or the node that makes the latent from a picture. */
interface Source {
  readonly latent: At | undefined;
  readonly fed: At | undefined;
}

/**
 * Whether a node makes a latent from a picture: a latent out, no latent in, and a linked picture in (`VAEEncode`'s and
 * `InpaintModelConditioning`'s `pixels`, a reference encoder's slots).
 */
function encodesPicture(read: Reader, node: Node): boolean {
  const spec = read.specs?.[node.class_type];
  if (spec?.output.includes('LATENT') !== true) {
    return false;
  }
  const inputs = inputsOf(read.specs, node.class_type);
  const pictures = (name: string, [type]: InputSpecOf): boolean =>
    type === 'IMAGE'
      ? isLink(node.inputs[name])
      : type === 'COMFY_AUTOGROW_V3' &&
        Object.keys(node.inputs).some(
          (one) => one.startsWith(`${name}.`) && isLink(node.inputs[one]),
        );
  return (
    !inputs.some(([, [type]]) => type === 'LATENT') &&
    inputs.some(([name, one]) => pictures(name, one))
  );
}

/**
 * Where a sampler's `latent_image` starts, following LATENT links back through the nodes that take a latent and give one (a batch, a
 * repeat, a noise mask): a size source, or the node that makes the latent from a picture; `undefined` when the way ends anywhere else,
 * or runs through another sampler (this one is a later pass).
 */
function latentSource(read: Reader, sampler: At): Source | undefined {
  let link = sampler.node.inputs.latent_image;
  for (let hops = 0; isLink(link) && hops < 64; hops += 1) {
    const from = read.peek(link[0]);
    if (from === undefined) {
      return undefined;
    }
    if (isLatentSource(read, from.node)) {
      return { latent: from, fed: undefined };
    }
    if (encodesPicture(read, from.node)) {
      return { latent: undefined, fed: from };
    }
    if ((SAMPLERS as readonly string[]).includes(from.node.class_type)) {
      return undefined;
    }
    const next = inputsOf(read.specs, from.node.class_type).find(
      ([name, [type]]) => type === 'LATENT' && isLink(from.node.inputs[name]),
    );
    link = next === undefined ? undefined : from.node.inputs[next[0]];
  }
  return undefined;
}

/**
 * The guidance of a path with no cfg: the `FluxGuidance` node in front of the guider's positive, looking through the nodes that pass
 * the conditioning on (`ReferenceLatent`); none when there is no such node.
 */
function guidanceOf(read: Reader, guider: At, positive: string): TemplateSlot | undefined {
  let link = guider.node.inputs[positive];
  for (let hops = 0; isLink(link) && hops < 16; hops += 1) {
    const from = read.node(link[0]);
    if (from.node.class_type === GUIDANCE) {
      return read.slot(from, 'guidance');
    }
    const through = conditioningInput(read.specs, from.node.class_type, link[1]);
    link = through === undefined ? undefined : from.node.inputs[through];
  }
  return undefined;
}

/** `SamplerCustomAdvanced`: noise, guider, sampler and sigmas upstream; the guider carries cfg and the conditionings. */
function samplerAdvanced(read: Reader, at: At, source: Source): Omit<Sampling, 'followers'> {
  const noise = read.upstream(at, 'noise');
  const select = read.upstream(at, 'sampler');
  const guider = read.upstream(at, 'guider');
  const positive = POSITIVE_INPUTS.find((name) => isLink(guider.node.inputs[name]));
  if (positive === undefined) {
    return stop(
      'wrong-upstream',
      `${guider.node.class_type} reads no conditioning of the inputs ${POSITIVE_INPUTS.join(', ')}`,
      { id: guider.id, cls: guider.node.class_type },
    );
  }
  const cfg = CFG_INPUTS.find((name) => name in guider.node.inputs);
  return {
    seed: optionalSlot(read, noise, 'noise_seed'),
    cfg: cfg === undefined ? guidanceOf(read, guider, positive) : read.slot(guider, cfg),
    sampler: optionalSlot(read, select, 'sampler_name'),
    ...sigmas(read, at),
    text: {
      at: guider,
      positive,
      negative: isLink(guider.node.inputs.negative) ? 'negative' : undefined,
    },
    ...source,
    samplerAt: at,
  };
}

/** The sampler classes that chain (a base and a refiner share the step range): the later one takes the earlier one's latent. */
const CHAINING = 'KSamplerAdvanced';

/** Whether a sampler is a later one of a chain: a `KSamplerAdvanced` whose `latent_image` comes from another one. */
function followsSampler(graph: ComfyGraph, node: At['node']): boolean {
  const link = node.inputs.latent_image;
  return node.class_type === CHAINING && isLink(link) && graph[link[0]]?.class_type === CHAINING;
}

/** The node a sampler reads its conditioning from: the guider of a `SamplerCustomAdvanced`, else the sampler itself. */
function textNodeOf(read: Reader, sampler: At): At {
  const link = sampler.node.inputs.guider;
  return (isLink(link) ? read.peek(link[0]) : undefined) ?? sampler;
}

/** The sampling inputs of the sampler path: the sampler fed by the latent source, and the others on the path after it. */
export function sampling(read: Reader, graph: ComfyGraph): Sampling {
  const { path, helpers } = firstSampling(read, graph);
  const followers = Object.entries(graph)
    .filter(
      ([id, node]) => (SAMPLERS as readonly string[]).includes(node.class_type) && !helpers.has(id),
    )
    .map(([id, node]) => textNodeOf(read, { id, node }))
    .filter((at) => at.id !== path.text.at.id);
  return { ...path, followers };
}

/** Whether `from` feeds `to`: `to` reads it through its inputs, at any depth. */
function feeds(graph: ComfyGraph, from: string, to: string): boolean {
  const seen = new Set<string>();
  const pending = [to];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const value of Object.values(graph[id]?.inputs ?? {})) {
      if (isLink(value) && !seen.has(value[0])) {
        if (value[0] === from) {
          return true;
        }
        seen.add(value[0]);
        pending.push(value[0]);
      }
    }
  }
  return false;
}

/**
 * The job's sampler among those that start on a latent source: when two do, the one the other feeds (a helper picture's sampler
 * upstream of it) is a helper and keeps the template's values; two that feed the output each on their own are refused. The helpers'
 * ids come with it, so their conditioning is no part of the prompt.
 */
function jobSampler<T extends { at: At }>(
  fed: readonly T[],
  graph: ComfyGraph,
): { main: T; helpers: Set<string> } | undefined {
  const owners = fed.filter(
    (one) => !fed.some((other) => other !== one && feeds(graph, one.at.id, other.at.id)),
  );
  const [main, second] = owners;
  return main === undefined || second !== undefined
    ? undefined
    : { main, helpers: new Set(fed.filter((one) => one !== main).map((one) => one.at.id)) };
}

/**
 * Whether a node at the end of a conditioning turns a text into it: it takes a CLIP model or types a multi-line text. A node that
 * takes neither (a fixed conditioning such as `LotusConditioning`) carries no prompt; a class the node list does not know counts as one.
 */
function readsText(read: Reader, node: Node): boolean {
  const known = read.specs?.[node.class_type] !== undefined;
  return (
    !known ||
    hasOwnText(read.specs, node) ||
    inputsOf(read.specs, node.class_type).some(([, [type]]) => type === 'CLIP')
  );
}

/**
 * The nodes a sampler's conditioning ends at, looking through the nodes that only pass a prompt on (a guidance node, a ControlNet
 * apply): the text encoders it reads, by id. Without a node list nothing is passed through, so a node is its own end.
 */
function encodersOf(read: Reader, sampler: At): ReadonlySet<string> {
  const text = textNodeOf(read, sampler);
  const ends = new Set<string>();
  const seen = new Set<string>();
  const pending = [...POSITIVE_INPUTS, 'negative']
    .map((name) => text.node.inputs[name])
    .filter(isLink);
  for (let link = pending.pop(); link !== undefined; link = pending.pop()) {
    const from = read.peek(link[0]);
    const key = `${link[0]}:${String(link[1])}`;
    if (from !== undefined && !seen.has(key)) {
      seen.add(key);
      const through = conditioningInput(read.specs, from.node.class_type, link[1]);
      const next = through === undefined ? undefined : from.node.inputs[through];
      if (isLink(next) && !hasOwnText(read.specs, from.node)) {
        pending.push(next);
      } else if (readsText(read, from.node)) {
        ends.add(from.id);
      }
    }
  }
  return ends;
}

/** The sampling inputs of the chain's first sampler, and the helper samplers upstream of it. */
function firstSampling(
  read: Reader,
  graph: ComfyGraph,
): { path: Omit<Sampling, 'followers'>; helpers: ReadonlySet<string> } {
  const samplers = Object.entries(graph)
    .filter(
      ([, node]) =>
        (SAMPLERS as readonly string[]).includes(node.class_type) && !followsSampler(graph, node),
    )
    .map(([id, node]) => ({ id, node }));
  const [first] = samplers;
  if (first === undefined) {
    return stop('no-sampler', "no sampler on the output's path");
  }
  const fed = samplers.flatMap((at) => {
    const source = latentSource(read, at);
    return source === undefined ? [] : [{ at, source }];
  });
  const [only, second] = fed;
  if (only === undefined) {
    return stop('no-latent', "the sampler's latent_image does not come from a latent source", {
      id: first.id,
      cls: first.node.class_type,
    });
  }
  const chosen = jobSampler(fed, graph);
  if (chosen === undefined) {
    const { at: other } = second ?? only;
    return stop('two-samplers', 'two sampler paths are live', {
      id: other.id,
      cls: other.node.class_type,
    });
  }
  const { at, source } = chosen.main;
  const shared = encodersOf(read, at);
  const own = fed.find(
    (one) =>
      chosen.helpers.has(one.at.id) &&
      [...encodersOf(read, one.at)].some((encoder) => !shared.has(encoder)),
  );
  if (own !== undefined) {
    return stop('two-samplers', 'a helper sampler reads text encoders of its own', {
      id: own.at.id,
      cls: own.at.node.class_type,
    });
  }
  const path =
    at.node.class_type === 'KSampler' || at.node.class_type === 'KSamplerAdvanced'
      ? ksampler(read, at, source)
      : at.node.class_type === 'SamplerCustom'
        ? samplerCustom(read, at, source)
        : samplerAdvanced(read, at, source);
  return { path, helpers: chosen.helpers };
}
