/**
 * The text trace of the binder: from the sampler's `positive` / `negative` back to the encoders the prompt is written
 * into, and the slots of each.

 * - An encoder is read from the engine's node list (CONDITIONING out, multi-line text in); the table of {@link ENCODERS} only corrects.
 *   One that writes both prompts holds the negative in `negative_prompt`, and the sampler reads it from the encoder's other output.
 * - The trace stops at `ConditioningZeroOut` (a negative fed from it has no binding: the node reads the POSITIVE encoder, so binding
 *   through it would overwrite the prompt) and passes a `FluxGuidance` node, and any node that only passes conditioning on and adds a
 *   picture to it (`ReferenceLatent`, a control net, a style model: as many CONDITIONING inputs as outputs, the output reading the input
 *   at its own place).
 * - A prompt typed in string nodes before the encoder is written where the template types it.
 */
import { conditioningInput, hasOwnText, inputsOf, isLink, isMultiline, stop } from './bind-read.ts';
import { POSITIVE_INPUTS } from './bind-sampler.ts';

import type { TemplateSlot } from '@onart/contracts';
import type { At, Node, Reader } from './bind-read.ts';
import type { Sampling } from './bind-sampler.ts';

/**
 * How a prompt is written into an encoder node: the input that holds the text, the other inputs that carry the same text, and the
 * input that holds the negative when the node writes both.
 */
interface EncoderKind {
  readonly text: string;
  readonly also: readonly string[];
  /** The input of the negative on the same node (`negative_prompt`); the sampler then reads it from another output. */
  readonly negative: string | undefined;
}

/** An encoder at the end of a text trace: the node, the output the trace left it by, and what it does as an encoder. */
interface Found {
  readonly encoder: At;
  readonly output: number;
  readonly kind: EncoderKind;
}

/**
 * The encoders whose text input is told here rather than read from the node list (a correction): the FLUX encoder takes the prompt in
 * `t5xxl` and keeps the template's own short text in `clip_l`. Any other class is read from the node list, see {@link encoderKind}.
 */
const ENCODERS: Readonly<Record<string, EncoderKind>> = {
  CLIPTextEncode: { text: 'text', also: [], negative: undefined },
  CLIPTextEncodeFlux: { text: 't5xxl', also: ['clip_l'], negative: undefined },
};

/** The input of an encoder that holds the negative prompt when the node writes both. */
const NEGATIVE_INPUT = 'negative_prompt';

/**
 * What a node does as an encoder, or `undefined` when it is none. The table above corrects; otherwise a class that gives CONDITIONING and
 * takes multi-line text is an encoder (per the node list): the first such input of the node is the prompt, `negative_prompt` is the
 * negative, and every other plain text input carries the prompt as well.
 */
function encoderKind(read: Reader, node: Node): EncoderKind | undefined {
  const known = ENCODERS[node.class_type];
  if (known !== undefined || read.specs === undefined) {
    return known;
  }
  if (!read.specs[node.class_type]?.output.includes('CONDITIONING')) {
    return undefined;
  }
  const inputs = inputsOf(read.specs, node.class_type);
  // A node that takes CONDITIONING only adds to a prompt encoded before it: the prompt written here would miss the real encoder.
  if (inputs.some(([, [type]]) => type === 'CONDITIONING')) {
    return undefined;
  }
  const names = inputs
    .filter(([name, spec]) => isMultiline(spec) && name in node.inputs)
    .map(([name]) => name);
  const [text, ...rest] = names.filter((name) => name !== NEGATIVE_INPUT);
  if (text === undefined) {
    return undefined;
  }
  return {
    text,
    also: rest.filter((name) => !isLink(node.inputs[name])),
    negative: names.includes(NEGATIVE_INPUT) ? NEGATIVE_INPUT : undefined,
  };
}

/**
 * The string nodes a text input may be fed by while the prompt is typed further back: the input a chain of them continues through
 * (`through`), and the input where the template types its text (`typed`, none for the text generator, whose own input is both).
 */
const TEXT_NODES: Readonly<Record<string, { through: string; typed?: string }>> = {
  TextGenerate: { through: 'prompt' },
  StringConcatenate: { through: 'string_a', typed: 'string_b' },
  StringReplace: { through: 'string', typed: 'replace' },
};

/** The conditioning node that passes a prompt on with a guidance value. */
const GUIDANCE = 'FluxGuidance';

/** The encoder at one end of the trace (through a guidance node), the `ConditioningZeroOut` that stops it (none), or a refusal. */
function textEnd(read: Reader, from: At, input: string): Found | undefined {
  const link = from.node.inputs[input];
  if (!isLink(link)) {
    return stop('wrong-upstream', `${from.node.class_type}.${input} is not linked`, {
      id: from.id,
      cls: from.node.class_type,
    });
  }
  const upstream = read.node(link[0]);
  if (upstream.node.class_type === 'ConditioningZeroOut') {
    return undefined;
  }
  if (upstream.node.class_type === GUIDANCE) {
    return textEnd(read, upstream, 'conditioning');
  }
  const through = conditioningInput(read.specs, upstream.node.class_type, link[1]);
  if (
    through !== undefined &&
    isLink(upstream.node.inputs[through]) &&
    !hasOwnText(read.specs, upstream.node)
  ) {
    return textEnd(read, upstream, through);
  }
  const kind = encoderKind(read, upstream.node);
  if (kind === undefined) {
    return stop(
      'no-encoder',
      `${from.node.class_type}.${input} comes from ${upstream.node.class_type}, which is no text encoder`,
      { id: upstream.id, cls: upstream.node.class_type },
    );
  }
  return { encoder: upstream, output: link[1], kind };
}

const isTextNode = (at: At | undefined): boolean =>
  at !== undefined && at.node.class_type in TEXT_NODES;

/** The input a text node is entered at: its chain input while another text node feeds that, else where its text is typed. */
function enteredAt(read: Reader, node: At): string {
  const spec = TEXT_NODES[node.node.class_type];
  const fed = spec === undefined ? undefined : node.node.inputs[spec.through];
  const chained = isLink(fed) && isTextNode(read.peek(fed[0]));
  return spec?.typed === undefined || chained
    ? (spec?.through ?? '')
    : (read.typed[node.id] ?? spec.typed);
}

/** The slot of an encoder's text: its own input, or where the template types the text when string nodes feed it. */
function textSlot(read: Reader, found: Found): TemplateSlot {
  let at = found.encoder;
  let input = found.kind.text;
  for (let value = at.node.inputs[input]; isLink(value); value = at.node.inputs[input]) {
    const from = read.peek(value[0]);
    if (from === undefined || !isTextNode(from)) {
      break;
    }
    at = from;
    input = enteredAt(read, from);
  }
  return read.slot(at, input);
}

/**
 * The encoder a later sampler reads, `undefined` when it reads no text there (a guider with no negative, a `ConditioningZeroOut`). Text
 * that reaches it some way the binder cannot follow is refused: that pass would ignore the prompt the job writes.
 */
function followerEncoder(
  read: Reader,
  follower: At,
  input: 'positive' | 'negative',
): Found | undefined {
  const { inputs } = follower.node;
  const name = input === 'negative' ? input : POSITIVE_INPUTS.find((one) => isLink(inputs[one]));
  return name !== undefined && isLink(inputs[name]) ? textEnd(read, follower, name) : undefined;
}

/** Every slot besides the main one that carries the text of the encoders the chain's later samplers read (a refiner) and of the encoder itself. */
function alsoSlots(
  read: Reader,
  sample: Sampling,
  input: 'positive' | 'negative',
  main: Found,
): TemplateSlot[] {
  const found: TemplateSlot[] = main.kind.also.map((name) => read.slot(main.encoder, name));
  for (const follower of sample.followers) {
    const encoder = followerEncoder(read, follower, input);
    if (encoder !== undefined) {
      found.push(textSlot(read, encoder));
      found.push(...encoder.kind.also.map((name) => read.slot(encoder.encoder, name)));
    }
  }
  const own = textSlot(read, main);
  return found.filter(
    (slot, at) =>
      !(slot.node === own.node && slot.input === own.input) &&
      found.findIndex((one) => one.node === slot.node && one.input === slot.input) === at,
  );
}

/**
 * The negative when one node writes both prompts: the sampler reads the positive from one output of it and the negative from another,
 * and the node holds the negative in its own input. `undefined` when it does not (the two are then the same text node, which is refused).
 */
function sharedNegative(positive: Found, negative: Found): TemplateSlot | undefined {
  const input = positive.kind.negative;
  // The later output is the negative: swapped, the prompt would go into what the sampler reads as the negative.
  return input !== undefined && positive.output < negative.output
    ? { node: positive.encoder.id, input }
    : undefined;
}

/**
 * The negative's slot and the slots that carry its text too (none when the template gives no negative). The same encoder as the
 * positive is allowed only when it holds a negative of its own and the sampler reads it from another output.
 */
function negativeOf(
  read: Reader,
  sample: Sampling,
  positive: Found,
  negative: Found | undefined,
): { slot: TemplateSlot | undefined; also: TemplateSlot[] } {
  if (negative === undefined) {
    return { slot: undefined, also: [] };
  }
  if (negative.encoder.id !== positive.encoder.id) {
    return {
      slot: textSlot(read, negative),
      also: alsoSlots(read, sample, 'negative', negative),
    };
  }
  const shared = sharedNegative(positive, negative);
  if (shared === undefined) {
    return stop('same-text-node', 'the positive and the negative are the same text node', {
      id: positive.encoder.id,
      cls: positive.encoder.node.class_type,
    });
  }
  return { slot: read.slot(read.node(shared.node), shared.input), also: [] };
}

/** The slots the prompt and the negative are written into, and the negative's own text. */
export function textBindings(
  read: Reader,
  sample: Sampling,
): {
  positive: TemplateSlot;
  negative: TemplateSlot | undefined;
  positiveAlso: TemplateSlot[];
  negativeAlso: TemplateSlot[];
  negativeText: string | undefined;
  /** The encoder the positive prompt is written into: where the trace to the text encoder's loader starts. */
  encoder: At;
} {
  const { at, positive: positiveInput, negative: negativeInput } = sample.text;
  const positive = textEnd(read, at, positiveInput);
  if (positive === undefined) {
    return stop('wrong-upstream', 'the positive prompt comes from ConditioningZeroOut', {
      id: at.id,
      cls: at.node.class_type,
    });
  }
  const negative = negativeInput === undefined ? undefined : textEnd(read, at, negativeInput);
  const { slot, also } = negativeOf(read, sample, positive, negative);
  return {
    positive: textSlot(read, positive),
    negative: slot,
    positiveAlso: alsoSlots(read, sample, 'positive', positive),
    negativeAlso: also,
    negativeText:
      slot === undefined ? undefined : String(read.node(slot.node).node.inputs[slot.input]),
    encoder: positive.encoder,
  };
}
