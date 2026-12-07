/**
 * Link resolution of the converter: a link of the UI workflow becomes an API link to the node that really
 * produces the value, or the value itself. On the way it flattens subgraph instances, passes through a bypassed node,
 * and folds constants, decided switches and pure calculators (`fold.ts`) away, so none of them reaches the graph.
 */
import { refuse, type Context, type Resolved } from './convert-context.ts';
import { FOLDERS, RAW_WIDGETS, TEXT_FOLDERS } from './fold.ts';
import { makeScope, SUBGRAPH_INPUT, SUBGRAPH_OUTPUT } from './ui.ts';
import { isWidgetType, layoutOf, MATCHED, plain, savedOf as savedMap } from './widgets.ts';

import type { Scope, UiNode, UiSubgraph } from './ui.ts';

/** The nodes that only hold a value; a link from one of them is replaced by the value (`PrimitiveNode` is the frontend's). */
const CONSTANTS = [
  'PrimitiveInt',
  'PrimitiveFloat',
  'PrimitiveString',
  'PrimitiveStringMultiline',
  'PrimitiveBoolean',
  'PrimitiveNode',
];
/** The switch node: a link from one whose condition is a constant is replaced by the chosen branch. */
const SWITCH = 'ComfySwitchNode';

/** The nodes that hand their one input on as a string and do nothing else (a preview): class → input. */
const PASSTHROUGH: Readonly<Record<string, string>> = { PreviewAny: 'source' };

/** The frontend's link relay: it has one input and hands it on, and never reaches the engine. */
const REROUTE = 'Reroute';

/** The flattened id of a node. */
export const idOf = (scope: Scope, node: UiNode): string => `${scope.prefix}${String(node.id)}`;

/** The inner link that feeds the subgraph's output slot. */
function innerOutput(
  child: Scope,
  slot: number,
): { origin: number; originSlot: number } | undefined {
  for (const link of child.links.values()) {
    if (link.target === SUBGRAPH_OUTPUT && link.targetSlot === slot) {
      return { origin: link.origin, originSlot: link.originSlot };
    }
  }
  return undefined;
}

/** Whether the scope is an instance of the subgraph `id`, or sits inside one. */
function isWithin(scope: Scope, id: string): boolean {
  const { instance } = scope;
  return instance !== undefined && (instance.subgraph.id === id || isWithin(instance.outer, id));
}

/** The widget inputs of a subgraph, in the order the instance saves their values. */
const widgetInputs = (subgraph: UiSubgraph): readonly number[] =>
  (subgraph.inputs ?? []).flatMap((one, slot) => (isWidgetType(one.type) ? [slot] : []));

/** Opens the scope of a subgraph instance (an instance inside an instance opens the same way). */
function openInstance(ctx: Context, scope: Scope, node: UiNode): Scope | undefined {
  const id = idOf(scope, node);
  const open = ctx.children.get(id);
  const subgraph = ctx.subgraphs.get(node.type);
  if (open !== undefined || subgraph === undefined) {
    return open;
  }
  const at = { node: id, class: node.type };
  if (isWithin(scope, node.type)) {
    refuse(ctx, 'nested-subgraph', 'a subgraph that contains itself', at);
    return undefined;
  }
  if (node.mode === 2) {
    refuse(ctx, 'muted', 'the subgraph node is not active', at);
  }
  const saved = Array.isArray(node.widgets_values) ? node.widgets_values.length : 0;
  if (saved > 0 && saved !== widgetInputs(subgraph).length) {
    refuse(
      ctx,
      'promoted-values',
      `the subgraph node saved ${String(saved)} values for ${String(widgetInputs(subgraph).length)} widget inputs`,
      at,
    );
  }
  const child = makeScope(`${id}:`, subgraph.nodes, subgraph.links, {
    subgraph,
    node,
    outer: scope,
  });
  ctx.children.set(id, child);
  return child;
}

/**
 * The value an instance saved for a widget input of its subgraph: the instance's `widgets_values` hold one value per widget input,
 * in the subgraph's order, and they win over the inner node's own (the frontend writes the instance's into the inner widget).
 */
function promotedValue(instance: NonNullable<Scope['instance']>, slot: number): Resolved {
  const values: unknown = instance.node.widgets_values;
  const value = Array.isArray(values)
    ? (values as unknown[])[widgetInputs(instance.subgraph).indexOf(slot)]
    : undefined;
  return plain(value) ? { kind: 'value', value, source: { promoted: true } } : { kind: 'promoted' };
}

/** A link that starts at the subgraph's input node: the outer node's input of the same name, or the promoted widget's value. */
function resolveSubgraphInput(ctx: Context, scope: Scope, linkId: number, slot: number): Resolved {
  const instance = scope.instance;
  const name = instance?.subgraph.inputs?.[slot]?.name;
  if (instance === undefined || name === undefined) {
    refuse(ctx, 'broken-link', `link ${String(linkId)} leaves a subgraph input outside a subgraph`);
    return { kind: 'refused' };
  }
  const outer = instance.node.inputs?.find((input) => input.name === name)?.link;
  return outer === undefined || outer === null
    ? promotedValue(instance, slot)
    : resolveLink(ctx, instance.outer, outer);
}

/** A link that starts at a subgraph instance's output: whatever the inner node feeding that output slot resolves to. */
function resolveInstanceOutput(ctx: Context, scope: Scope, node: UiNode, slot: number): Resolved {
  if (node.mode === 4) {
    // a bypassed instance hands on like any bypassed node, by the type its subgraph declares for the output
    return resolvePassthrough(ctx, scope, node, slot);
  }
  const child = openInstance(ctx, scope, node);
  if (child === undefined) {
    return { kind: 'refused' };
  }
  const id = idOf(scope, node);
  const inner = innerOutput(child, slot);
  const origin = inner === undefined ? undefined : child.nodes.get(inner.origin);
  if (inner === undefined || inner.origin === SUBGRAPH_INPUT) {
    refuse(ctx, 'passthrough', `subgraph ${id} output ${String(slot)} is not fed by an inner node`);
    return { kind: 'refused' };
  }
  if (origin === undefined) {
    refuse(ctx, 'broken-link', `subgraph ${id} output ${String(slot)} starts at a missing node`);
    return { kind: 'refused' };
  }
  return resolveOrigin(ctx, child, origin, inner.originSlot);
}

/** The type a node's output carries: its class's (the node list), or the one its subgraph declares for an instance. */
function outputType(ctx: Context, node: UiNode, slot: number): string | undefined {
  return ctx.subgraphs.has(node.type)
    ? ctx.subgraphs.get(node.type)?.outputs?.[slot]?.type
    : ctx.fixture.specs[node.type]?.output[slot];
}

/**
 * A bypassed node hands each output the input of the same type (the first one linked), as the frontend does. An output no input
 * can feed is `absent`: its consumer's optional input stays unset, and a required one refuses where it is read.
 */
function resolvePassthrough(ctx: Context, scope: Scope, node: UiNode, slot: number): Resolved {
  const type = outputType(ctx, node, slot);
  const feed = (node.inputs ?? []).find(
    (input) =>
      input.link !== undefined &&
      input.link !== null &&
      (type === undefined || type === '*' || type === MATCHED || input.type === type),
  );
  return feed?.link === undefined || feed.link === null
    ? { kind: 'absent' }
    : resolveLink(ctx, scope, feed.link);
}

/** The value a constant node holds: what its `value` input is linked to, else its own widget (also when a subgraph promotes the widget). */
function resolveConstant(ctx: Context, scope: Scope, node: UiNode): Resolved {
  const linked = node.inputs?.find((input) => input.name === 'value')?.link;
  const fed = linked === undefined || linked === null ? undefined : resolveLink(ctx, scope, linked);
  const title = node.title === undefined ? {} : { title: node.title };
  if (fed !== undefined && fed.kind !== 'promoted') {
    return fed.kind === 'value'
      ? { ...fed, source: { ...title, promoted: fed.source?.promoted === true } }
      : fed;
  }
  const value: unknown = Array.isArray(node.widgets_values) ? node.widgets_values[0] : undefined;
  if (!plain(value)) {
    refuse(ctx, 'bad-value', 'the constant node holds no plain value', {
      node: idOf(scope, node),
      class: node.type,
    });
    return { kind: 'refused' };
  }
  return { kind: 'value', value, source: { ...title, promoted: fed !== undefined } };
}

/** The widget values of a node by input name. */
const savedOf = (ctx: Context, node: UiNode): ReadonlyMap<string, unknown> =>
  savedMap(
    layoutOf(
      ctx.fixture,
      node.type,
      Array.isArray(node.widgets_values) ? node.widgets_values : [],
      new Set((node.inputs ?? []).map((one) => one.name)),
    ),
  );

/** What a folding node reads from one input: a value, a real node feeding it, or a refusal already recorded. */
type Read =
  | { readonly kind: 'value'; readonly value: unknown }
  | { readonly kind: 'real' }
  | { readonly kind: 'refused' };

/**
 * The value of one input of a switch or calculator: what its link folds to, else the node's own widget (also when the input is
 * a promoted widget of a subgraph). A link to a real node is `real`.
 */
function foldedInput(ctx: Context, scope: Scope, node: UiNode, name: string): Read {
  const linked = node.inputs?.find((input) => input.name === name)?.link;
  const resolved =
    linked === undefined || linked === null ? undefined : resolveLink(ctx, scope, linked);
  if (resolved === undefined || resolved.kind === 'promoted') {
    return { kind: 'value', value: savedOf(ctx, node).get(name) };
  }
  if (resolved.kind === 'absent') {
    refuse(ctx, 'bypassed-required', `${name} is fed only by a bypassed node`, {
      node: idOf(scope, node),
      class: node.type,
    });
    return { kind: 'refused' };
  }
  return resolved.kind === 'value'
    ? resolved
    : { kind: resolved.kind === 'link' ? 'real' : 'refused' };
}

/** A switch's condition when it is a constant, else `undefined` (it comes from a real node). */
function switchFlag(ctx: Context, scope: Scope, node: UiNode): boolean | undefined {
  const read = foldedInput(ctx, scope, node, 'switch');
  return read.kind === 'value' && typeof read.value === 'boolean' ? read.value : undefined;
}

/** The chosen branch of a switch with a constant condition, or `undefined` when the condition is not constant. */
function resolveSwitch(ctx: Context, scope: Scope, node: UiNode): Resolved | undefined {
  const flag = switchFlag(ctx, scope, node);
  if (flag === undefined) {
    return undefined;
  }
  const name = flag ? 'on_true' : 'on_false';
  const branch = node.inputs?.find((input) => input.name === name)?.link;
  if (branch === undefined || branch === null) {
    refuse(ctx, 'missing-input', `the switch is ${String(flag)} and ${name} is not connected`, {
      node: idOf(scope, node),
      class: node.type,
    });
    return { kind: 'refused' };
  }
  return resolveLink(ctx, scope, branch);
}

/**
 * The value a calculator node comes to when every input is a plain value (its own widget, a constant or another calculator),
 * else `undefined`: the node is then copied like any other.
 */
function resolveCalculation(
  ctx: Context,
  scope: Scope,
  node: UiNode,
  slot: number,
): Resolved | undefined {
  const saved = savedOf(ctx, node);
  const values = new Map<string, unknown>();
  for (const name of saved.keys()) {
    const read = foldedInput(ctx, scope, node, name);
    if (read.kind !== 'value') {
      return read.kind === 'refused' ? { kind: 'refused' } : undefined;
    }
    values.set(name, read.value);
  }
  if (ctx.keep.text && TEXT_FOLDERS.includes(node.type)) {
    return undefined;
  }
  values.set(RAW_WIDGETS, node.widgets_values);
  const value = FOLDERS[node.type]?.(values, slot);
  return value === undefined ? undefined : { kind: 'value', value };
}

/** What a node's input resolves to, for a node that hands it on; an input nothing feeds is refused. */
function resolveInput(ctx: Context, scope: Scope, node: UiNode, name: string): Resolved {
  const linked = node.inputs?.find((input) => input.name === name)?.link;
  if (linked === undefined || linked === null) {
    refuse(ctx, 'missing-input', `${name} is not connected`, {
      node: idOf(scope, node),
      class: node.type,
    });
    return { kind: 'refused' };
  }
  return resolveLink(ctx, scope, linked);
}

/** What a relay hands on: whatever its one input is linked to; a relay with nothing linked is refused. */
function resolveReroute(ctx: Context, scope: Scope, node: UiNode): Resolved {
  const linked = node.inputs?.find((input) => input.link !== undefined && input.link !== null);
  if (node.mode === 2 || linked?.link === undefined || linked.link === null) {
    refuse(
      ctx,
      node.mode === 2 ? 'muted' : 'missing-input',
      node.mode === 2 ? 'the node is muted' : 'a Reroute has nothing connected',
      { node: idOf(scope, node), class: node.type },
    );
    return { kind: 'refused' };
  }
  return resolveLink(ctx, scope, linked.link);
}

/** What the origin of a link resolves to: through an instance, a relay, a bypass, a constant, a switch or a calculator, else the node itself. */
function resolveOrigin(ctx: Context, scope: Scope, origin: UiNode, slot: number): Resolved {
  if (ctx.subgraphs.has(origin.type)) {
    return resolveInstanceOutput(ctx, scope, origin, slot);
  }
  if (origin.type === REROUTE) {
    return resolveReroute(ctx, scope, origin);
  }
  if (origin.mode === 4) {
    return resolvePassthrough(ctx, scope, origin, slot);
  }
  const through = PASSTHROUGH[origin.type];
  if (through !== undefined) {
    return resolveInput(ctx, scope, origin, through);
  }
  if (CONSTANTS.includes(origin.type)) {
    return resolveConstant(ctx, scope, origin);
  }
  const chosen =
    origin.type === SWITCH
      ? resolveSwitch(ctx, scope, origin)
      : origin.type in FOLDERS
        ? resolveCalculation(ctx, scope, origin, slot)
        : undefined;
  return (
    chosen ?? {
      kind: 'link',
      link: [idOf(scope, origin), slot],
      target: { scope, node: origin },
    }
  );
}

/** A link resolved to an API link `[id, slot]` and its node, a value, or «the promoted widget's value». */
export function resolveLink(ctx: Context, scope: Scope, linkId: number): Resolved {
  const link = scope.links.get(linkId);
  if (link === undefined) {
    refuse(ctx, 'broken-link', `link ${String(linkId)} does not exist`);
    return { kind: 'refused' };
  }
  if (link.origin === SUBGRAPH_INPUT) {
    return resolveSubgraphInput(ctx, scope, linkId, link.originSlot);
  }
  const origin = scope.nodes.get(link.origin);
  if (origin === undefined) {
    refuse(
      ctx,
      'broken-link',
      `link ${String(linkId)} starts at a missing node ${String(link.origin)}`,
    );
    return { kind: 'refused' };
  }
  return resolveOrigin(ctx, scope, origin, link.originSlot);
}
