/**
 * `POST /inspect`: what the page computed, as the DevTools Elements pane shows it.
 * Per matched node: the box model (content / padding / border / margin), `getBoundingClientRect`,
 * computed styles, the node's text, and whether it sits in the viewport or is covered by another
 * node at its centre. Read-only, so the user's instance answers it too.
 */
import { asRecord, fieldOf, listOf, numberOf, textOf } from '../values.ts';
import { boxModelOf, findNodes } from './dom.ts';

import type { AgentRect } from '../../ports.ts';
import type { BoxModel } from './dom.ts';
import type { CdpSession } from './session.ts';

/** The computed styles returned unless the caller asks for others. */
const DEFAULT_STYLE_PROPS = [
  'display',
  'position',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'color',
  'background-color',
  'margin',
  'padding',
  'gap',
  'width',
  'height',
  'overflow',
  'z-index',
  'opacity',
  'transform',
] as const;

/** The most nodes one call describes. */
export const MAX_INSPECT_NODES = 50;

/** What the page itself says of a node (run with `Runtime.callFunctionOn`, `this` = the node). */
const NODE_PROBE = `function () {
  const r = this.getBoundingClientRect();
  const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
    (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
  const left = Math.max(r.left, 0), top = Math.max(r.top, 0);
  const right = Math.min(r.right, innerWidth), bottom = Math.min(r.bottom, innerHeight);
  const inViewport = right > left && bottom > top;
  let coveredBy = null;
  if (inViewport) {
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    if (hit && hit !== this && !this.contains(hit)) coveredBy = describe(hit);
  }
  return {
    tag: describe(this),
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    text: (this.innerText || this.textContent || '').trim().slice(0, 200),
    inViewport,
    coveredBy,
  };
}`;

/** One described node. */
export interface InspectedNode {
  readonly tag: string;
  readonly box: BoxModel | null;
  readonly rect: AgentRect;
  readonly styles: Readonly<Record<string, string>>;
  readonly text: string;
  readonly visible: {
    readonly inViewport: boolean;
    readonly covered: boolean;
    readonly coveredBy: string | null;
  };
}

/** What `inspect` takes. */
export interface InspectRequest {
  readonly selector: string;
  /** Extra style names, or `["*"]` for all of them. */
  readonly props: readonly string[];
  readonly all: boolean;
}

const wantedStyles = (props: readonly string[]): readonly string[] | undefined =>
  props.includes('*') ? undefined : [...new Set([...DEFAULT_STYLE_PROPS, ...props])];

const pairOf = (item: unknown): [string, string] | undefined => {
  const { name, value } = asRecord(item);
  return typeof name === 'string' && typeof value === 'string' ? [name, value] : undefined;
};

const isPair = (pair: [string, string] | undefined): pair is [string, string] => pair !== undefined;

const stylesOf = async (
  cdp: CdpSession,
  nodeId: number,
  props: readonly string[],
): Promise<Record<string, string>> => {
  const wanted = wantedStyles(props);
  const list = listOf(
    fieldOf(await cdp.send('CSS.getComputedStyleForNode', { nodeId }), 'computedStyle'),
  );
  const pairs = list.map(pairOf).filter(isPair);
  return Object.fromEntries(pairs.filter(([name]) => wanted?.includes(name) ?? true));
};

const probeOf = async (cdp: CdpSession, nodeId: number): Promise<Record<string, unknown>> => {
  const resolved = await cdp.send('DOM.resolveNode', { nodeId });
  const objectId = fieldOf(fieldOf(resolved, 'object'), 'objectId');
  if (typeof objectId !== 'string') throw new Error('DOM.resolveNode answered no object');
  try {
    const answer = await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: NODE_PROBE,
      returnByValue: true,
    });
    return asRecord(fieldOf(fieldOf(answer, 'result'), 'value'));
  } finally {
    await cdp.send('Runtime.releaseObject', { objectId }).catch(() => undefined);
  }
};

const rectOf = (value: unknown): AgentRect => {
  const rect = asRecord(value);
  return {
    x: numberOf(rect.x),
    y: numberOf(rect.y),
    width: numberOf(rect.width),
    height: numberOf(rect.height),
  };
};

const describeNode = async (
  cdp: CdpSession,
  nodeId: number,
  props: readonly string[],
): Promise<InspectedNode> => {
  const box = await boxModelOf(cdp, nodeId);
  const styles = await stylesOf(cdp, nodeId, props);
  const probe = await probeOf(cdp, nodeId);
  const covering = textOf(probe.coveredBy);
  const coveredBy = covering === '' ? null : covering;
  return {
    tag: textOf(probe.tag),
    box: box ?? null,
    rect: rectOf(probe.rect),
    styles,
    text: textOf(probe.text),
    visible: { inViewport: probe.inViewport === true, covered: coveredBy !== null, coveredBy },
  };
};

/** Describes the first node matching the selector, or up to {@link MAX_INSPECT_NODES} with `all`; an empty list is no match. */
export const inspectNodes = async (
  cdp: CdpSession,
  request: InspectRequest,
): Promise<readonly InspectedNode[]> => {
  const ids = await findNodes(cdp, request.selector, request.all ? MAX_INSPECT_NODES : 1);
  const nodes: InspectedNode[] = [];
  for (const id of ids) nodes.push(await describeNode(cdp, id, request.props));
  return nodes;
};
