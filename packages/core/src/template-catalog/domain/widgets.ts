/**
 * The widget order of a node class: a widget's value is its position in `widgets_values`, named by the class's
 * input order from `/object_info` (required then optional, widget-type inputs only), with one extra control slot after every
 * INT input that has `control_after_generate` or is named `seed` / `noise_seed`, and one upload slot after a choice that takes an
 * upload (`LoadImage`'s `image`).

 * The V3 inputs (`COMFY_DYNAMICCOMBO_V3`, `COMFY_AUTOGROW_V3`) are laid out as the engine's own API names them
 * (`comfy_api/latest/_io.py`, `finalize_prefix`): a dynamic combo is a widget whose chosen option brings its inputs right after it,
 * named `<combo>.<input>`; an autogrow group is sockets only, named `<group>.<slot>`, and only the slots the file lists exist.
 */
import { autogrowNames } from '@onart/contracts';

import type { ObjectInfoFixture } from '@onart/contracts';

/** A plain value a widget holds. */
export type Value = string | number | boolean;
/** One input spec of `/object_info`: `[type or option list, options?]`. */
export type InputSpec = readonly [unknown, Record<string, unknown>?];

const WIDGET_TYPES = ['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO', 'COLOR'];
const DYNAMIC_COMBO = 'COMFY_DYNAMICCOMBO_V3';
const AUTOGROW = 'COMFY_AUTOGROW_V3';

/** The type a node of a matched input gives: whatever it was given (a resize, a switch). */
export const MATCHED = 'COMFY_MATCHTYPE_V3';

/** Whether an input is a widget (a value in `widgets_values`) rather than a socket. */
const isWidget = ([type, options]: InputSpec): boolean =>
  options?.forceInput !== true &&
  (Array.isArray(type) || WIDGET_TYPES.includes(String(type)) || type === DYNAMIC_COMBO);

/** Whether a socket type is a widget's (a subgraph input of such a type keeps a value on its instance). */
export const isWidgetType = (type: string | undefined): boolean =>
  type !== undefined && WIDGET_TYPES.includes(type);

/** Whether an input takes a plain value, as a widget or as a socket the frontend lets a value feed (not a model, latent, …). */
export const takesValue = ([type]: InputSpec): boolean =>
  Array.isArray(type) ||
  type === DYNAMIC_COMBO ||
  String(type)
    .split(',')
    .every((one) => WIDGET_TYPES.includes(one));

/**
 * Whether a widget input is followed by the `control_after_generate` slot: the flag in the spec (the engine writes `true`, or the
 * string of the control's default such as `"fixed"`) or, for a top-level input, the seed names.
 */
const hasControlSlot = (name: string, [type, options]: InputSpec, topLevel: boolean): boolean => {
  const flag = options?.control_after_generate;
  return (
    type === 'INT' &&
    (flag === true ||
      typeof flag === 'string' ||
      (topLevel && (name === 'seed' || name === 'noise_seed')))
  );
};

/**
 * Whether a widget is followed by the frontend's upload button (`image_upload`, `video_upload`, …): the file keeps a value for it
 * (`"image"`) right after the choice, which no input of the class takes. Only a choice has the button: a painter's text keeps none.
 */
const hasUploadSlot = ([type, options]: InputSpec): boolean =>
  (Array.isArray(type) || type === 'COMBO') &&
  Object.entries(options ?? {}).some(([key, value]) => key.endsWith('_upload') && value === true);

/** Whether a saved value is a plain one. */
export const plain = (value: unknown): value is Value =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/** One input of a node as the file lays it out: its API name, spec, whether the engine requires it and its saved widget value. */
export interface LaidInput {
  readonly name: string;
  readonly spec: InputSpec;
  readonly required: boolean;
  /** The saved widget value; the spec's default when the file predates a required widget; none for a socket. */
  readonly saved: unknown;
}

/** A node's inputs in widget order, and the widget counts the node may have saved. */
export interface Layout {
  readonly inputs: readonly LaidInput[];
  /** The position after the last widget. */
  readonly end: number;
  /** The position after the last required widget that has no default: fewer saved values than this is a mismatch. */
  readonly requiredEnd: number;
}

type Group = Readonly<Record<string, InputSpec>>;
interface Inputs {
  readonly required?: Group;
  readonly optional?: Group;
}

/** One input of the class waiting to be laid out. */
interface Wanted {
  readonly name: string;
  readonly spec: InputSpec;
  readonly required: boolean;
  /** Whether the input belongs to the class itself, not to an option of a dynamic combo. */
  readonly topLevel: boolean;
}

/** One option of a dynamic combo: its key and the inputs it brings. */
interface ComboOption {
  readonly key: unknown;
  readonly inputs?: Inputs;
}

/** The mutable walk of a layout. */
interface Walk {
  readonly values: readonly unknown[];
  readonly sockets: ReadonlySet<string>;
  readonly inputs: LaidInput[];
  position: number;
  requiredEnd: number;
}

const groupsOf = (inputs: Inputs | undefined): [boolean, Group][] => [
  [true, inputs?.required ?? {}],
  [false, inputs?.optional ?? {}],
];

/** The spec every slot of an autogrow group shares, and its slot names. */
function autogrowOf(spec: InputSpec): { names: readonly string[]; slot: InputSpec | undefined } {
  const template = spec[1]?.template as { input?: Inputs } | undefined;
  const slot = groupsOf(template?.input)
    .flatMap(([, group]) => Object.values(group))
    .at(0);
  return { names: autogrowNames(spec), slot };
}

/** The saved value at the walk's position: absent past the end of the file, then a required widget's default stands in. */
function widgetValue(walk: Walk, spec: InputSpec, required: boolean): unknown {
  if (walk.position < walk.values.length) {
    return walk.values[walk.position];
  }
  const fallback = spec[1]?.default;
  return required && plain(fallback) ? fallback : undefined;
}

/** The saved value of a widget: a dynamic combo past the end of the file takes its first option. */
function savedOfWidget(walk: Walk, { spec, required }: Wanted): unknown {
  const options = spec[1]?.options as readonly ComboOption[] | undefined;
  return walk.position >= walk.values.length && spec[0] === DYNAMIC_COMBO
    ? options?.[0]?.key
    : widgetValue(walk, spec, required);
}

/** Adds a widget (and, for a dynamic combo, the inputs of its chosen option); moves the position past its slots. */
function addWidget(walk: Walk, wanted: Wanted): void {
  const { name, spec, required, topLevel } = wanted;
  const saved = savedOfWidget(walk, wanted);
  walk.inputs.push({ name, spec, required, saved });
  walk.position +=
    hasControlSlot(name.split('.').at(-1) ?? name, spec, topLevel) || hasUploadSlot(spec) ? 2 : 1;
  const options = spec[1]?.options as readonly ComboOption[] | undefined;
  const chosen = spec[0] === DYNAMIC_COMBO ? options?.find((one) => one.key === saved) : undefined;
  for (const [childRequired, group] of groupsOf(chosen?.inputs)) {
    for (const [child, childSpec] of Object.entries(group)) {
      add(walk, {
        name: `${name}.${child}`,
        spec: childSpec,
        required: required && childRequired,
        topLevel: false,
      });
    }
  }
}

/** Adds one input of the class: a widget, an autogrow group's listed sockets, or a socket. */
function add(walk: Walk, wanted: Wanted): void {
  const { name, spec, required } = wanted;
  if (spec[0] === AUTOGROW) {
    const { names, slot } = autogrowOf(spec);
    for (const one of names.filter((slotName) => walk.sockets.has(`${name}.${slotName}`))) {
      walk.inputs.push({
        name: `${name}.${one}`,
        spec: slot ?? spec,
        required: false,
        saved: undefined,
      });
    }
  } else if (isWidget(spec)) {
    addWidget(walk, wanted);
  } else {
    walk.inputs.push({ name, spec, required, saved: undefined });
  }
}

/**
 * The inputs of a class in widget order, with the saved value of each. `sockets` are the input names the file lists for the node
 * (an autogrow slot exists only when listed).
 */
export function layoutOf(
  fixture: ObjectInfoFixture,
  cls: string,
  values: readonly unknown[],
  sockets: ReadonlySet<string> = new Set(),
): Layout {
  const walk: Walk = { values, sockets, inputs: [], position: 0, requiredEnd: 0 };
  for (const [required, group] of groupsOf(fixture.specs[cls]?.input)) {
    for (const [name, spec] of Object.entries(group)) {
      const before = walk.inputs.length;
      add(walk, { name, spec, required, topLevel: true });
      const own = walk.inputs[before];
      if (required && own !== undefined && isWidget(spec) && spec[1]?.default === undefined) {
        walk.requiredEnd = walk.position;
      }
    }
  }
  return { inputs: walk.inputs, end: walk.position, requiredEnd: walk.requiredEnd };
}

/** The saved value of each input of a class by API name. */
export const savedOf = (layout: Layout): ReadonlyMap<string, unknown> =>
  new Map(layout.inputs.map((one) => [one.name, one.saved]));
