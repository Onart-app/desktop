/**
 * The UI → API converter (our own, because no reusable one exists). Pure, refused by default: a
 * node the rules below do not cover is not converted, and the answer says why, node by node.

 * - Only the live output's cone is converted: the conversion starts at each active `SaveImage` / `PreviewImage` and follows the
 *   links backwards, so a node the output does not reach (a note, a preview, a branch nobody uses) is never looked at.
 * - An object `widgets_values`, a muted node on a live path, a legacy group node and a subgraph that contains itself are refused.
 *   Constants, decided switches and calculators are folded away, a `Reroute` (frontend-only) is a passthrough, a bypassed node
 *   (a subgraph instance too) hands each consumer its input of the same type, as ComfyUI runs it: with none, an optional input of
 *   the consumer stays unset and a required one is refused (`bypassed-required`); a subgraph is flattened at any depth (`resolve.ts`).
 * - Where the file does not fit the class, the node list wins and the answer says so (`warnings`): saved widget values past the
 *   class's last widget are dropped, and a choice the engine does not list takes the spec's default.
 * - A widget's value is its position in `widgets_values`, named by the class's widget order (`widgets.ts`). A linked input takes
 *   the link instead.
 */
import { compareNodeIds, specDefault } from '@onart/contracts';

import { OUTPUTS, PREVIEW_IMAGE, SAVE_ADVANCED } from './allow.ts';
import { listedChoice } from './choices.ts';
import { refuse, warn } from './convert-context.ts';
import {
  CUT_INPUTS,
  EXPANDERS,
  TEXT_FOLDERS,
  TEXT_INPUTS,
  TYPED_SIDES,
  typedSide,
} from './fold.ts';
import { idOf, resolveLink } from './resolve.ts';
import { makeScope, widgetValues } from './ui.ts';
import { layoutOf, plain, takesValue } from './widgets.ts';

import type { ComfyGraph, ObjectInfoFixture } from '@onart/contracts';
import type {
  Context,
  Item,
  Link,
  NodeAt,
  Refusal,
  Resolved,
  Source,
  Warning,
} from './convert-context.ts';
import type { ModelRef, Scope, UiNode, UiWorkflow } from './ui.ts';
import type { InputSpec, Value } from './widgets.ts';

export type { Refusal, Warning } from './convert-context.ts';

/** A converted workflow: the API graph and the models each node names (`properties.models`), by flattened node id. */
export interface Converted {
  readonly graph: ComfyGraph;
  readonly models: Readonly<Record<string, readonly ModelRef[]>>;
  /**
   * The input of a two-sided string node (`StringConcatenate`) that the template types its text into, where the file tells: the
   * other side is fixed text (a trigger word, a style). Absent for a node the file does not tell apart.
   */
  readonly typed?: Readonly<Record<string, string>>;
  /** What the converter dropped or replaced to build the graph (extra saved values, an unlisted choice); absent when nothing. */
  readonly warnings?: readonly Warning[];
}

/** The converter's answer: the converted workflow, or every refusal found. */
export type ConvertResult =
  | { readonly ok: true; readonly value: Converted }
  | { readonly ok: false; readonly refusals: readonly Refusal[] };

/** The refusal for a node that cannot be converted at all, or `undefined` when the node is fine. */
function nodeRefusal(
  ctx: Context,
  node: UiNode,
): { code: Refusal['code']; message: string } | undefined {
  const { fixture } = ctx;
  if (node.mode === 2) return { code: 'muted', message: 'the node is muted' };
  if (fixture.apiNodes.includes(node.type))
    return { code: 'api-node', message: 'a paid partner API node' };
  if (!fixture.classes.includes(node.type))
    return { code: 'unknown-class', message: 'a class our engine does not have (custom or newer)' };
  if (!(node.type in fixture.specs))
    return { code: 'class-not-allowed', message: 'a class outside the allow-list' };
  return undefined;
}

/** The socket and widget links the file lists for a node, by input name; an input the class lacks is refused. */
function linkTable(
  ctx: Context,
  node: UiNode,
  known: ReadonlySet<string>,
  at: NodeAt,
): Map<string, number> {
  const links = new Map<string, number>();
  for (const input of node.inputs ?? []) {
    if (!known.has(input.name)) {
      refuse(ctx, 'unknown-input', `the file has an input ${input.name} the class does not`, at);
    } else if (input.link !== undefined && input.link !== null) {
      links.set(input.name, input.link);
    }
  }
  return links;
}

/**
 * A required input nothing fills: it takes the spec's default; with no default it is refused, and where a bypassed node was all
 * that fed it, the refusal says so.
 */
function requiredValue(
  ctx: Context,
  resolved: Resolved | undefined,
  missing: { name: string; fallback: Value | undefined },
  at: NodeAt,
): Value | undefined {
  if (resolved?.kind === 'absent') {
    refuse(
      ctx,
      'bypassed-required',
      `required input ${missing.name} is fed only by a bypassed node`,
      at,
    );
  } else if (missing.fallback !== undefined) {
    return missing.fallback;
  } else {
    refuse(ctx, 'missing-input', `required input ${missing.name} has no value or link`, at);
  }
  return undefined;
}

/** The value of one input: its link or folded value, else the saved widget value; refuses a value that is not plain. */
function inputValue(
  ctx: Context,
  resolved: Resolved | undefined,
  saved: { name: string; value: unknown; required: boolean; fallback: Value | undefined },
  at: NodeAt,
): Value | Link | undefined {
  if (resolved?.kind === 'link') {
    return resolved.link;
  }
  if (resolved?.kind === 'value') {
    return resolved.value;
  }
  if (plain(saved.value)) {
    return saved.value;
  }
  if (saved.value !== undefined) {
    refuse(ctx, 'bad-value', `${saved.name} is not a plain value`, at);
    return undefined;
  }
  return saved.required ? requiredValue(ctx, resolved, saved, at) : undefined;
}

/**
 * Checks a node's saved widget values against the class: fewer than the class requires is refused (a widget added mid-class shifts
 * same-type values into wrong inputs). Values past the class's last widget belong to a widget the class no longer has: they are
 * dropped, with a warning. A trailing optional widget the template predates (fewer values) is fine: the input is left out.
 */
function checkWidgetCount(
  ctx: Context,
  count: { saved: number; requiredEnd: number; position: number },
  at: NodeAt,
): void {
  if (count.saved < count.requiredEnd) {
    refuse(
      ctx,
      'widget-count',
      `the class has ${String(count.requiredEnd)} to ${String(count.position)} widget values, the node saved ${String(count.saved)}`,
      at,
    );
  } else if (count.saved > count.position) {
    warn(
      ctx,
      `the node saved ${String(count.saved)} widget values and the class takes ${String(count.position)}: the rest are dropped`,
      at,
    );
  }
}

/** One input of a node: its value or link (none when refused or empty), and the node it comes from, still to convert. */
interface InputRead {
  readonly value?: Value | Link;
  readonly upstream?: Item;
  /** Where a folded value came from (a constant node, a promoted widget). */
  readonly source?: Source;
}

/** Where a resolved link's value came from, when it came from a constant or a promoted widget. */
function sourceOf(resolved: Resolved): Source | undefined {
  if (resolved.kind === 'promoted') {
    return { promoted: true };
  }
  return resolved.kind === 'value' ? resolved.source : undefined;
}

/** Reads one input of a node: resolves its link, folds a constant into a value input, falls back to the saved widget value. */
function readInput(
  ctx: Context,
  scope: Scope,
  input: {
    name: string;
    spec: InputSpec;
    link: number | undefined;
    saved: unknown;
    required: boolean;
    /** Whether the string nodes before this input stay in the graph (`TEXT_INPUTS`). */
    keep: boolean;
  },
  at: NodeAt,
): InputRead {
  ctx.keep.text = input.keep;
  const resolved = input.link === undefined ? undefined : resolveLink(ctx, scope, input.link);
  ctx.keep.text = false;
  if (resolved?.kind === 'refused') {
    return {};
  }
  if (resolved?.kind === 'value' && !takesValue(input.spec)) {
    refuse(ctx, 'bad-value', `${input.name} is not a value input, a constant cannot feed it`, at);
    return {};
  }
  const value = inputValue(
    ctx,
    resolved,
    {
      name: input.name,
      value: input.saved,
      required: input.required,
      fallback: specDefault(input.spec),
    },
    at,
  );
  const source = resolved === undefined ? undefined : sourceOf(resolved);
  return {
    ...(value === undefined ? {} : { value }),
    ...(resolved?.kind === 'link' ? { upstream: resolved.target } : {}),
    ...(source === undefined ? {} : { source }),
  };
}

/** The text a prompt-expansion node (`EXPANDERS`) stands for: what its text input reads, followed through another such node. */
function expandedText(ctx: Context, item: Item): InputRead {
  const { node, scope } = item;
  const name = EXPANDERS[node.type] ?? '';
  const at = { node: idOf(scope, node), class: node.type };
  const values = widgetValues(node);
  if (values === undefined) {
    refuse(ctx, 'object-widgets', 'widgets_values is an object, not an array', at);
    return {};
  }
  const listed = new Set((node.inputs ?? []).map((one) => one.name));
  const own = layoutOf(ctx.fixture, node.type, values, listed).inputs.find(
    (one) => one.name === name,
  );
  if (own === undefined) {
    refuse(ctx, 'unknown-input', `the class has no input ${name}`, at);
    return {};
  }
  const link = node.inputs?.find((one) => one.name === name)?.link ?? undefined;
  const read = readInput(
    ctx,
    scope,
    { name, spec: own.spec, link, saved: own.saved, required: false, keep: true },
    at,
  );
  return read.upstream !== undefined && read.upstream.node.type in EXPANDERS
    ? expandedText(ctx, read.upstream)
    : read;
}

/**
 * Reads one input of a node by the tables of `fold.ts`: a text input the job's prompt reaches through keeps its string nodes, a cut
 * input is not followed, and a link from a prompt-expansion node is replaced by the text that node reads.
 */
function readNodeInput(
  ctx: Context,
  scope: Scope,
  node: UiNode,
  input: {
    name: string;
    spec: InputSpec;
    link: number | undefined;
    saved: unknown;
    required: boolean;
  },
): InputRead {
  const { name, spec } = input;
  const at = { node: idOf(scope, node), class: node.type };
  const keep =
    TEXT_INPUTS[node.type] === name || (TEXT_FOLDERS.includes(node.type) && spec[0] === 'STRING');
  const cut = CUT_INPUTS[node.type] === name;
  const first = readInput(ctx, scope, { ...input, link: cut ? undefined : input.link, keep }, at);
  return first.upstream !== undefined && first.upstream.node.type in EXPANDERS
    ? expandedText(ctx, first.upstream)
    : first;
}

/** The inputs of one node and the nodes they come from, still to convert. `inputs` is `undefined` when something was refused. */
function nodeInputs(
  ctx: Context,
  scope: Scope,
  node: UiNode,
): { inputs: Record<string, Value | Link> | undefined; upstream: Item[]; typed?: string } {
  const at = { node: idOf(scope, node), class: node.type };
  const values = widgetValues(node);
  if (values === undefined) {
    refuse(ctx, 'object-widgets', 'widgets_values is an object, not an array', at);
    return { inputs: undefined, upstream: [] };
  }
  const listed = new Set((node.inputs ?? []).map((one) => one.name));
  const layout = layoutOf(ctx.fixture, node.type, values, listed);
  const links = linkTable(ctx, node, new Set(layout.inputs.map((one) => one.name)), at);
  const before = ctx.refusals.length;
  const inputs: Record<string, Value | Link> = {};
  const upstream: Item[] = [];
  const sources: Record<string, Source | undefined> = {};
  for (const { name, spec, required, saved } of layout.inputs) {
    const read = readNodeInput(ctx, scope, node, {
      name,
      spec,
      link: links.get(name),
      saved,
      required,
    });
    if (read.value !== undefined) {
      inputs[name] = listedChoice(ctx, { name, spec, value: read.value }, at);
    }
    if (read.upstream !== undefined) {
      upstream.push(read.upstream);
    }
    sources[name] = read.source;
  }
  checkWidgetCount(
    ctx,
    { saved: values.length, requiredEnd: layout.requiredEnd, position: layout.end },
    at,
  );
  const sides = TYPED_SIDES[node.type];
  const typed = sides === undefined ? undefined : typedSide(sides, sources);
  return {
    inputs: ctx.refusals.length === before ? inputs : undefined,
    upstream,
    ...(typed === undefined ? {} : { typed }),
  };
}

/** What the conversion has built so far. */
interface Output {
  readonly graph: ComfyGraph;
  readonly models: Record<string, readonly ModelRef[]>;
  readonly typed: Record<string, string>;
}

/** Converts one node into `out` (or refuses it); returns the nodes its inputs come from. */
function convertItem(ctx: Context, item: Item, out: Output): Item[] {
  const id = idOf(item.scope, item.node);
  const why = nodeRefusal(ctx, item.node);
  if (why !== undefined) {
    refuse(ctx, why.code, why.message, { node: id, class: item.node.type });
    return [];
  }
  const { inputs, upstream, typed } = nodeInputs(ctx, item.scope, item.node);
  if (inputs !== undefined) {
    out.graph[id] = { class_type: item.node.type, inputs };
    if (typed !== undefined) {
      out.typed[id] = typed;
    }
    if (item.node.properties?.models !== undefined) {
      out.models[id] = item.node.properties.models;
    }
  }
  return upstream;
}

/** Whether the workflow defines legacy group nodes (an empty table is none). */
const definesGroupNodes = (ui: UiWorkflow): boolean => {
  const groups = ui.extra?.groupNodes;
  return typeof groups === 'object' && groups !== null && Object.keys(groups).length > 0;
};

/** `SaveImageAdvanced` as `SaveImage`: a job takes one PNG, so the choice of file formats goes and the prefix stays. */
const asSaveImage = (node: UiNode): UiNode =>
  node.type === SAVE_ADVANCED
    ? { ...node, type: 'SaveImage', widgets_values: [widgetValues(node)?.[0] ?? ''] }
    : node;

/** The workflow with every `SaveImageAdvanced` made a `SaveImage`, in the top graph and in the subgraphs. */
const withSaveImage = (ui: UiWorkflow): UiWorkflow => ({
  ...ui,
  ...(ui.nodes === undefined ? {} : { nodes: ui.nodes.map(asSaveImage) }),
  ...(ui.definitions?.subgraphs === undefined
    ? {}
    : {
        definitions: {
          ...ui.definitions,
          subgraphs: ui.definitions.subgraphs.map((one) => ({
            ...one,
            ...(one.nodes === undefined ? {} : { nodes: one.nodes.map(asSaveImage) }),
          })),
        },
      }),
});

/** The live outputs: the active image outputs of the top graph, or only the saves among them. */
const liveOutputs = (top: Scope, previews: boolean): Item[] =>
  [...top.nodes.values()]
    .filter(
      (node) =>
        OUTPUTS.includes(node.type) &&
        (node.mode ?? 0) === 0 &&
        (previews || node.type !== PREVIEW_IMAGE),
    )
    .map((node) => ({ scope: top, node }));

/**
 * Converts a UI workflow to an API graph over the engine's `/object_info` fixture. Every refusal is typed with the node and
 * class; a workflow with any refusal yields none of the graph. A workflow refused with its previews is tried again with its saves
 * alone, when it has one (a preview of boxes drawn on a picture is no part of the job): the answer is the graph of that, else the
 * first refusals.
 */
export function convertWorkflow(source: UiWorkflow, fixture: ObjectInfoFixture): ConvertResult {
  const ui = withSaveImage(source);
  const all = convertFrom(ui, fixture, true);
  if (all.ok || !hasSave(ui)) {
    return all;
  }
  const saved = convertFrom(ui, fixture, false);
  return saved.ok ? saved : all;
}

/** Whether the top graph has an active save node. */
const hasSave = (ui: UiWorkflow): boolean =>
  liveOutputs(makeScope('', ui.nodes, ui.links), false).length > 0;

/** One conversion of the workflow from its live outputs (the previews among them, or not). */
function convertFrom(ui: UiWorkflow, fixture: ObjectInfoFixture, previews: boolean): ConvertResult {
  const ctx: Context = {
    fixture,
    refusals: [],
    warnings: [],
    children: new Map(),
    keep: { text: false },
    subgraphs: new Map((ui.definitions?.subgraphs ?? []).map((one) => [one.id, one])),
  };
  if (definesGroupNodes(ui)) {
    refuse(ctx, 'group-nodes', 'the workflow defines legacy group nodes');
  }
  const out: Output = { graph: {}, models: {}, typed: {} };
  const queue = liveOutputs(makeScope('', ui.nodes, ui.links), previews);
  const seen = new Set(queue.map((item) => idOf(item.scope, item.node)));
  for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
    for (const next of convertItem(ctx, item, out)) {
      const nextId = idOf(next.scope, next.node);
      if (!seen.has(nextId)) {
        seen.add(nextId);
        queue.push(next);
      }
    }
  }
  if (ctx.refusals.length > 0) {
    return { ok: false, refusals: ctx.refusals };
  }
  const ids = Object.keys(out.graph).sort(compareNodeIds);
  return {
    ok: true,
    value: {
      graph: Object.fromEntries(ids.map((id) => [id, out.graph[id]])) as ComfyGraph,
      models: out.models,
      ...(Object.keys(out.typed).length === 0 ? {} : { typed: out.typed }),
      ...(ctx.warnings.length === 0 ? {} : { warnings: ctx.warnings }),
    },
  };
}
