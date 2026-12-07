// The check every ComfyUI adapter runs on the graphs it builds: an API-format graph against node specs captured from
// the engine's `/object_info`, the way the engine validates a prompt. It moved here from the Qwen adapter so the template adapter and
// the importer use one copy. Pure; the specs are data the adapter's tests load from their own fixture.
// The graph check also refuses a node that makes ComfyUI read a model file again or a loader Onart does not hold
// (`held-loaders.ts`), so every adapter's test runs the rule.

import { comboChoices, refusedNodeReason } from './held-loaders.ts';

/** A link to another node's output in ComfyUI's API format: `[nodeId, outputIndex]`. */
type ComfyLink = readonly [string, number];

/** One node of an API-format graph: its class and its inputs (values or links). */
export interface ComfyNode {
  readonly class_type: string;
  readonly inputs: Record<string, string | number | boolean | ComfyLink>;
}

/** An API-format graph (`POST /prompt` → `prompt`), keyed by node id. */
export type ComfyGraph = Record<string, ComfyNode>;

/** One input spec of `/object_info`: `[type or legacy option list, options?]`. */
export type InputSpec = readonly [unknown, Record<string, unknown>?];

/** One node class of `/object_info`, as far as the check reads it. */
export interface NodeClassSpec {
  readonly input: {
    readonly required?: Record<string, InputSpec>;
    readonly optional?: Record<string, InputSpec>;
  };
  readonly output: readonly string[];
}

/**
 * The fixture the importer and the golden tests share: what the engine's `/object_info` says, cut down to what
 * conversion and `checkGraph` read. Captured on the CPU after an engine install or update.
 */
export interface ObjectInfoFixture {
  /** The ComfyUI version that answered (`launch.py`'s `comfyui` field, e.g. `0.40.0`). */
  readonly comfyui: string;
  /** Every node class the engine has. A template class absent here is a custom or newer node: refused. */
  readonly classes: readonly string[];
  /** The classes that call a paid partner API (`api_node` in `/object_info`): refused. */
  readonly apiNodes: readonly string[];
  /** The specs of the classes conversion reads (inputs in order, outputs), keyed by class. */
  readonly specs: Readonly<Record<string, NodeClassSpec>>;
}

/** Inputs whose choices are filled at run time, so their listed choices are not checked. */
export interface GraphCheckOptions {
  /** `Class.input` names, e.g. `LoadImage.image` (staged per job). */
  readonly runtimeChoices: ReadonlySet<string>;
  /**
   * `Class.input` → names the manifest offers beyond the captured choices: every variant's file of a loader input
   * (`UNETLoader.unet_name`, …). The fixture was captured with only the default files on disk, and which variants are
   * present is the catalog's job, not the graph's. A name outside the captured choices and this list is still refused.
   */
  readonly manifestChoices?: Readonly<Record<string, readonly string[]>>;
}

type Value = ComfyNode['inputs'][string];

const isLink = (value: Value | undefined): value is readonly [string, number] =>
  Array.isArray(value);

function numberIssue(value: Value, spec: InputSpec): string | undefined {
  const [type, options = {}] = spec;
  if (typeof value !== 'number' || (type === 'INT' && !Number.isInteger(value))) {
    return `expected ${String(type)}, got ${JSON.stringify(value)}`;
  }
  const { min, max } = options;
  if ((typeof min === 'number' && value < min) || (typeof max === 'number' && value > max)) {
    return `${String(value)} is outside ${String(min)}..${String(max)}`;
  }
  return undefined;
}

/** The type an input of a matched kind (a resize, a switch) is given: the type its own link carries, else the types it allows. */
const MATCHED = 'COMFY_MATCHTYPE_V3';

/** The depth a matched type is followed back through nodes that only pass a type on. */
const MATCH_DEPTH = 8;

/**
 * The type one output of a node carries. A matched output (`COMFY_MATCHTYPE_V3`) carries what its matched input was given: that
 * input's link is followed back; a literal or a missing link leaves it matched, and `matchedAllows` judges it by the types the input allows (`IMAGE,MASK`).
 */
function producedType(
  link: readonly [string, number],
  graph: ComfyGraph,
  specs: Specs,
  depth = 0,
): string | undefined {
  const source = graph[link[0]];
  const cls = source === undefined ? undefined : specs[source.class_type];
  const type = cls?.output[link[1]];
  if (type !== MATCHED || source === undefined || cls === undefined) {
    return type;
  }
  for (const [name, spec] of Object.entries({ ...cls.input.required, ...cls.input.optional })) {
    const given = source.inputs[name];
    if (spec[0] === MATCHED && isLink(given) && depth < MATCH_DEPTH) {
      return producedType(given, graph, specs, depth + 1);
    }
  }
  return MATCHED;
}

/** Whether a matched output can carry `type`: the types its node's matched input allows. */
function matchedAllows(
  link: readonly [string, number],
  type: string,
  graph: ComfyGraph,
  specs: Specs,
): boolean {
  const source = graph[link[0]];
  const cls = source === undefined ? undefined : specs[source.class_type];
  return Object.values({ ...cls?.input.required, ...cls?.input.optional }).some((spec) => {
    const allowed = (spec[1]?.template as { allowed_types?: string } | undefined)?.allowed_types;
    return spec[0] === MATCHED && allowed?.split(',').includes(type) === true;
  });
}

function linkIssue(
  value: Value,
  type: string,
  graph: ComfyGraph,
  specs: Specs,
): string | undefined {
  if (!isLink(value)) {
    return `expected a ${type} link, got ${JSON.stringify(value)}`;
  }
  const produced = producedType(value, graph, specs);
  // a matched output nothing could resolve (a literal fed it) fits any type its node's matched input allows
  const fits = produced === MATCHED ? matchedAllows(value, type, graph, specs) : produced === type;
  return fits ? undefined : `links to ${value[0]}[${String(value[1])}] = ${String(produced)}`;
}

type Specs = Readonly<Record<string, NodeClassSpec>>;

/** The names the manifest offers for one input (`Class.input`), beyond the engine's listed choices. */
const offeredChoices = (key: string, options: GraphCheckOptions): readonly unknown[] =>
  options.manifestChoices?.[key] ?? [];

/**
 * A combo value is fine when it is among the engine's listed choices or a name the manifest offers for this input
 * (`Class.input`), or when the input is a runtime one (not checked).
 */
function choiceIssue(
  value: Value,
  choices: readonly unknown[],
  key: string,
  options: GraphCheckOptions,
): string | undefined {
  if (options.runtimeChoices.has(key)) {
    return undefined;
  }
  const fits = [...choices, ...offeredChoices(key, options)].includes(value);
  return fits ? undefined : `${JSON.stringify(value)} is not a listed choice`;
}

/** The JavaScript type a value of each plain widget type (besides the numbers) has. */
const PLAIN_TYPEOF: Readonly<Record<string, string>> = {
  STRING: 'string',
  COLOR: 'string',
  BOOLEAN: 'boolean',
};

/** Checks one input value against its spec; `undefined` when it fits. */
function valueIssue(
  value: Value,
  spec: InputSpec,
  key: string,
  context: Context,
): string | undefined {
  const choices = comboChoices(spec);
  if (choices !== undefined) {
    return choiceIssue(value, choices, key, context.options);
  }
  const type = String(spec[0]);
  if (SCALARS.includes(type) && isLink(value)) {
    // a widget input fed by another node (a primitive, a string node): the link must carry the same type
    return linkIssue(value, type, context.graph, context.specs);
  }
  if (type === MATCHED) {
    return matchedIssue(value, spec, context);
  }
  if (type === DYNAMIC_COMBO) {
    return optionIssue(value, spec);
  }
  if (type === 'INT' || type === 'FLOAT') {
    return numberIssue(value, spec);
  }
  const expected = PLAIN_TYPEOF[type];
  if (expected !== undefined) {
    return typeof value === expected ? undefined : `expected ${type}`;
  }
  return linkIssue(value, type, context.graph, context.specs);
}

/** A dynamic combo's value is one of its options' keys. */
function optionIssue(value: Value, spec: InputSpec): string | undefined {
  const keys = optionsOf(spec).map((one) => one.key);
  return keys.includes(value) ? undefined : `${JSON.stringify(value)} is not an option`;
}

/** A matched input (`IMAGE,MASK`) takes a link that carries one of the types it allows. */
function matchedIssue(value: Value, spec: InputSpec, context: Context): string | undefined {
  const allowed = (spec[1]?.template as { allowed_types?: string } | undefined)?.allowed_types;
  if (!isLink(value)) {
    return `expected a ${allowed ?? 'matched'} link, got ${JSON.stringify(value)}`;
  }
  const produced = producedType(value, context.graph, context.specs);
  return produced === MATCHED || allowed?.split(',').includes(String(produced)) === true
    ? undefined
    : `links to ${value[0]}[${String(value[1])}] = ${String(produced)}, not ${allowed ?? 'a matched type'}`;
}

interface Context {
  readonly graph: ComfyGraph;
  readonly specs: Specs;
  readonly options: GraphCheckOptions;
}

/** An Autogrow group's template: its slot names (listed, or a prefix with a count) and the spec every slot shares. */
interface AutogrowTemplate {
  readonly names?: readonly string[];
  readonly prefix?: string;
  readonly max?: number;
  readonly input?: { readonly required?: Record<string, InputSpec> };
}

/**
 * The slot names of an Autogrow group's spec: the names its template lists, else the dynamic ones, the template's prefix with a
 * number (`image0`, `image1`, … up to its `max`).
 */
export function autogrowNames(spec: InputSpec): readonly string[] {
  const template = spec[1]?.template as AutogrowTemplate | undefined;
  if (template?.names !== undefined) {
    return template.names;
  }
  const { prefix, max } = template ?? {};
  return typeof prefix === 'string' && typeof max === 'number' && max > 0
    ? Array.from({ length: Math.min(max, 64) }, (_, at) => `${prefix}${String(at)}`)
    : [];
}

/** The spec of one Autogrow slot (`images` + `image_1`), when the group has that slot. */
function autogrowSlot(group: InputSpec | undefined, slot: string): InputSpec | undefined {
  if (group?.[0] !== 'COMFY_AUTOGROW_V3') {
    return undefined;
  }
  const template = group[1]?.template as AutogrowTemplate | undefined;
  const slotSpec = Object.values(template?.input?.required ?? {})[0];
  return autogrowNames(group).includes(slot) ? slotSpec : undefined;
}

/** The default of an input spec when it has one (a plain value), else `undefined`. */
export function specDefault(spec: InputSpec): string | number | boolean | undefined {
  const fallback = spec[1]?.default;
  return typeof fallback === 'string' ||
    typeof fallback === 'number' ||
    typeof fallback === 'boolean'
    ? fallback
    : undefined;
}

const DYNAMIC_COMBO = 'COMFY_DYNAMICCOMBO_V3';

/** The widget types a link may feed in place of a typed value. */
const SCALARS = ['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COLOR'];

/** One option of a dynamic combo: its key and the inputs it brings. */
interface ComboOption {
  readonly key: unknown;
  readonly inputs?: {
    readonly required?: Record<string, InputSpec>;
    readonly optional?: Record<string, InputSpec>;
  };
}

const optionsOf = (spec: InputSpec): readonly ComboOption[] => {
  const listed: unknown = spec[1]?.options;
  return Array.isArray(listed) ? (listed as ComboOption[]) : [];
};

/**
 * The spec of an input a dynamic combo's chosen option brings, named `<combo>.<input>` (also nested): the option is the one
 * the node's own value for the combo names.
 */
function comboChild(
  all: Record<string, InputSpec>,
  name: string,
  inputs: ComboNode['inputs'],
): InputSpec | undefined {
  const parts = name.split('.');
  let scope = all;
  for (const [at, part] of parts.slice(0, -1).entries()) {
    const group = scope[part];
    const chosen =
      group?.[0] === DYNAMIC_COMBO ? inputs[parts.slice(0, at + 1).join('.')] : undefined;
    const option =
      group === undefined ? undefined : optionsOf(group).find((one) => one.key === chosen);
    scope = { ...option?.inputs?.required, ...option?.inputs?.optional };
  }
  return scope[parts.at(-1) ?? ''];
}

type ComboNode = Pick<ComfyNode, 'inputs'>;

/** The spec of `name` on a class, also for an Autogrow slot such as `images.image_1` and a dynamic combo's input. */
function specFor(cls: NodeClassSpec, name: string, node: ComboNode): InputSpec | undefined {
  const all = { ...cls.input.required, ...cls.input.optional };
  const direct = all[name];
  if (direct !== undefined) {
    return direct;
  }
  const [group = '', slot = ''] = name.split('.');
  return autogrowSlot(all[group], slot) ?? comboChild(all, name, node.inputs);
}

/** The refusal of a node's class (`held-loaders.ts`), as a line; none when the class may run. */
function refusalIssues(id: string, node: ComfyNode): string[] {
  const refusal = refusedNodeReason(node.class_type);
  return refusal === undefined ? [] : [`${id} ${node.class_type}: ${refusal}`];
}

function nodeIssues(id: string, node: ComfyNode, context: Context): string[] {
  const cls = context.specs[node.class_type];
  if (cls === undefined) {
    return [...refusalIssues(id, node), `${id}: unknown class ${node.class_type}`];
  }
  const issues: string[] = refusalIssues(id, node);
  for (const [name, spec] of Object.entries(cls.input.required ?? {})) {
    if (spec[0] !== 'COMFY_AUTOGROW_V3' && !(name in node.inputs)) {
      issues.push(`${id} ${node.class_type}: missing required ${name}`);
    }
  }
  for (const [name, value] of Object.entries(node.inputs)) {
    const spec = specFor(cls, name, node);
    const issue =
      spec === undefined
        ? 'unknown input'
        : valueIssue(value, spec, `${node.class_type}.${name}`, context);
    if (issue !== undefined) {
      issues.push(`${id} ${node.class_type}.${name}: ${issue}`);
    }
  }
  return issues;
}

/**
 * Checks an API-format graph against node specs taken from ComfyUI's `/object_info`, the
 * way the engine validates a prompt: every class known, required inputs present, no unknown
 * inputs, combo values among the listed choices (model file names included, plus the manifest's own via
 * `manifestChoices`), numbers in
 * range and links pointing at an output of the right type. Returns one line per problem.
 */
export function checkGraph(graph: ComfyGraph, specs: Specs, options: GraphCheckOptions): string[] {
  const context = { graph, specs, options };
  return Object.entries(graph).flatMap(([id, node]) => nodeIssues(id, node, context));
}
