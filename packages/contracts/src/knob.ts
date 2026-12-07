import { z } from 'zod';

import { nextFreeId } from './lora-chain.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { KnobBinding } from './template-bindings.ts';

// A model's own knobs: a literal input of its graph the panel, `onart` and MCP set with no code per model. The manifest lists
// them (`knobs`), the request carries the values that matter (`advanced.params`), the job and the frame keep only what departs from
// the knob's own default, so a value equal to the graph's is the same picture and the same frame key.

/** A knob's name: the input's own name, a repeat numbered in node order (`guidance`, `guidance2`). */
export const KnobNameSchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/);
/** A knob's name. */
export type KnobName = z.infer<typeof KnobNameSchema>;

/** A knob's value: a number, a switch or a choice. */
export const KnobValueSchema = z.union([z.number(), z.boolean(), z.string()]);
/** A knob's value. */
export type KnobValue = z.infer<typeof KnobValueSchema>;

/** Knob values by name: a request's `advanced.params`, a job's `params`, a profile's, a model's. */
export const KnobValuesSchema = z.record(KnobNameSchema, KnobValueSchema);
/** Knob values by name. */
export type KnobValues = z.infer<typeof KnobValuesSchema>;

const KnobCommon = {
  /** Shown as the control's name; absent: the words table, else the input's own name. */
  label: z.string().min(1).optional(),
  /** The engine's «advanced» input: drawn after the others. */
  more: z.literal(true).optional(),
  /** The engine's tooltip, raw. */
  hint: z.string().min(1).optional(),
};

const NumberKnob = {
  ...KnobCommon,
  kind: z.literal('number'),
  int: z.literal(true).optional(),
  default: z.number(),
  min: z.number(),
  max: z.number(),
  step: z.number().positive(),
  track: z.tuple([z.number(), z.number()]),
};
const SwitchKnob = { ...KnobCommon, kind: z.literal('switch'), default: z.boolean() };
const ChoiceKnob = {
  ...KnobCommon,
  kind: z.literal('choice'),
  default: z.string(),
  options: z.array(z.string()).min(2),
};

/**
 * One knob of a model: the graph's own value is its `default`. A number has the node's bound (`min`, `max`: what a value may reach)
 * and the slider's ends (`track`, {@link knobTrack}).
 */
export const ManifestKnobSchema = z.discriminatedUnion('kind', [
  z.strictObject(NumberKnob),
  z.strictObject(SwitchKnob),
  z.strictObject(ChoiceKnob),
]);
/** One knob of a model. */
export type ManifestKnob = z.infer<typeof ManifestKnobSchema>;

/** What `models.list` adds to a knob: its name, and the graph's own value (`recommended`) when `default` is the user's. */
const InfoShape = { name: KnobNameSchema, recommended: KnobValueSchema };

/** One knob as the panel draws it (`ModelInfo.knobs`): `default` is the effective one, `recommended` the graph's. */
export const ModelKnobInfoSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...NumberKnob, ...InfoShape }),
  z.strictObject({ ...SwitchKnob, ...InfoShape }),
  z.strictObject({ ...ChoiceKnob, ...InfoShape }),
]);
/** One knob of a model as the panel draws it. */
export type ModelKnobInfo = z.infer<typeof ModelKnobInfoSchema>;

/** A manifest's knobs by name. */
export const ManifestKnobsSchema = z.record(KnobNameSchema, ManifestKnobSchema);
/** A manifest's knobs by name. */
export type ManifestKnobs = z.infer<typeof ManifestKnobsSchema>;

/** The longest span a slider shows whole: a bound past it slides to {@link knobTrack}'s own ends. */
const TRACK_SPAN = 10;

/**
 * The slider's ends of a number knob from the node's bound: the whole bound when it is short (a bound up to 10), else up to
 * `max(10, 2·|default|)` (a `guidance` of 4 in 0..100 slides 0..10 and types to 100, as cfg does); a lower end of a bound that
 * goes below zero stays at `-hi` at most.
 */
export function knobTrack(
  bound: { readonly min: number; readonly max: number },
  fallback: number,
): [number, number] {
  const { min, max } = bound;
  const hi =
    max <= TRACK_SPAN
      ? max
      : Math.min(max, Math.max(TRACK_SPAN, Math.ceil(2 * Math.abs(fallback))));
  const lo = min >= 0 ? min : Math.max(min, -hi);
  return [lo, hi];
}

/** Why a value is not a knob's: `type` (not the knob's kind), `range` (past the node's bound), `option` (not on the list). */
export type KnobRefusal = 'type' | 'range' | 'option';

/** A number against the knob's kind (whole for an `INT`) and the node's bound. */
function numberRefusal(
  knob: Extract<ManifestKnob, { kind: 'number' }>,
  value: KnobValue,
): KnobRefusal | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'type';
  }
  if (knob.int === true && !Number.isInteger(value)) {
    return 'type';
  }
  return value < knob.min || value > knob.max ? 'range' : undefined;
}

/** What is wrong with `value` for `knob`, or `undefined` when it fits. */
export function knobRefusal(knob: ManifestKnob, value: KnobValue): KnobRefusal | undefined {
  switch (knob.kind) {
    case 'switch':
      return typeof value === 'boolean' ? undefined : 'type';
    case 'choice':
      if (typeof value !== 'string') {
        return 'type';
      }
      return knob.options.includes(value) ? undefined : 'option';
    case 'number':
      return numberRefusal(knob, value);
  }
}

/**
 * Whether two values of a knob are one value: a whole number or a word exactly, a fraction when it falls on the same step of the
 * slider, so a typed 6 equals a graph's `6.000000000000001` and is no departure.
 */
export const sameKnobValue = (
  knob: {
    readonly kind: string;
    readonly int?: true | undefined;
    readonly step?: number | undefined;
  },
  a: KnobValue,
  b: KnobValue,
): boolean =>
  a === b ||
  (knob.int !== true &&
    knob.step !== undefined &&
    typeof a === 'number' &&
    typeof b === 'number' &&
    Math.round(a / knob.step) === Math.round(b / knob.step));

/**
 * The values of `values` that depart from the knobs' own defaults (what a job and a frame keep), in the manifest's order; a name
 * the manifest has no knob for is dropped. `undefined` when none departs, so a frame made before knobs, or with every knob at its
 * default, has no `params` at all.
 */
export function knobDepartures(
  knobs: ManifestKnobs | undefined,
  values: Readonly<KnobValues> | undefined,
): KnobValues | undefined {
  if (knobs === undefined || values === undefined) {
    return undefined;
  }
  const kept = Object.entries(knobs).flatMap(([name, knob]) => {
    const value = values[name];
    return value === undefined || sameKnobValue(knob, value, knob.default)
      ? []
      : [[name, value] as const];
  });
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

/**
 * `values` as far as a model takes them: a name the model has no knob for, or a value its knob refuses, is dropped (a profile or a
 * frame made for another graph). `undefined` when nothing is left.
 */
export function knobsTaken(
  knobs: ManifestKnobs | undefined,
  values: Readonly<KnobValues> | undefined,
): KnobValues | undefined {
  if (knobs === undefined || values === undefined) {
    return undefined;
  }
  const kept = Object.entries(values).filter(([name, value]) => {
    const knob = knobs[name];
    return knob !== undefined && knobRefusal(knob, value) === undefined;
  });
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
}

/**
 * The names in `values` a model does not take (no such knob, or a value it refuses): a stale request, profile or frame made for another
 * graph. Such a value is left out with a warning, never refused.
 */
export function knobsRefused(
  knobs: ManifestKnobs | undefined,
  values: Readonly<KnobValues> | undefined,
): string[] {
  const taken = knobsTaken(knobs, values) ?? {};
  return Object.keys(values ?? {}).filter((name) => !(name in taken));
}

/**
 * Splices a knob's node into a graph (`KnobBinding.splice`): a new node of the class takes the link `at` held and the knob's value,
 * and `at` reads the new node instead. Mutates `graph`; the entry's own graph stays for a job that sets no such knob.
 */
export function spliceKnob(
  graph: ComfyGraph,
  { splice }: Extract<KnobBinding, { splice: unknown }>,
  value: KnobValue,
): void {
  const holder = graph[splice.at.node];
  const held = holder?.inputs[splice.at.input];
  if (holder === undefined || !Array.isArray(held)) {
    throw new Error(`node ${splice.at.node} has no link at ${splice.at.input} to splice after`);
  }
  const id = String(nextFreeId(graph));
  graph[id] = {
    class_type: splice.class,
    inputs: { [splice.through]: held, [splice.input]: value },
  };
  holder.inputs[splice.at.input] = [id, 0];
}
