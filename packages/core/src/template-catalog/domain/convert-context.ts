/** The converter's shared state and answers: what a refusal is, and what a link resolves to. */
import type { ObjectInfoFixture } from '@onart/contracts';
import type { Value } from './widgets.ts';
import type { Scope, UiNode, UiSubgraph } from './ui.ts';

/** Why a template (or a node of it) is not converted. */
export type RefusalCode =
  | 'group-nodes'
  | 'muted'
  | 'bypassed'
  | 'bypassed-required'
  | 'object-widgets'
  | 'widget-count'
  | 'nested-subgraph'
  | 'api-node'
  | 'unknown-class'
  | 'class-not-allowed'
  | 'unknown-input'
  | 'missing-input'
  | 'broken-link'
  | 'bad-value'
  | 'passthrough'
  | 'promoted-values';

/** One refusal, with the node (flattened id) and class it was found on when there is one. */
export interface Refusal {
  readonly code: RefusalCode;
  readonly node?: string;
  readonly class?: string;
  /** What is wrong, in plain words. */
  readonly message: string;
}

/** Something the converter changed or dropped to build the graph, where the template is still built: shown, never silent. */
export interface Warning {
  readonly node: string;
  readonly class: string;
  /** What was changed, in plain words. */
  readonly message: string;
}

/** A link of the API graph: `[node id, output index]`. */
export type Link = readonly [string, number];

/** A node waiting to be converted, with the scope it lives in. */
export interface Item {
  readonly scope: Scope;
  readonly node: UiNode;
}

/** Where a folded value came from: the title of the constant node that held it, and whether a subgraph promotes it to its outside. */
export interface Source {
  readonly title?: string;
  readonly promoted: boolean;
}

/** What a link of the UI workflow comes to. */
export type Resolved =
  /** An API node's output, and the node to convert. */
  | { readonly kind: 'link'; readonly link: Link; readonly target: Item }
  /** A constant node or a decided switch folded away: the value. */
  | { readonly kind: 'value'; readonly value: Value; readonly source?: Source }
  /** A subgraph input with nothing linked outside: the promoted widget's own value. */
  | { readonly kind: 'promoted' }
  /** A bypassed node with no input of the output's type: nothing feeds the consumer (an optional input stays unset). */
  | { readonly kind: 'absent' }
  | { readonly kind: 'refused' };

/** Where a refusal happened. */
export interface NodeAt {
  readonly node: string;
  readonly class: string;
}

/** The state of one conversion. */
export interface Context {
  readonly fixture: ObjectInfoFixture;
  readonly refusals: Refusal[];
  readonly warnings: Warning[];
  /** The scope of each opened subgraph instance, by `<scope prefix><node id>`. */
  readonly children: Map<string, Scope>;
  /**
   * Set while the link into a text input that a job's prompt reaches through (`TEXT_INPUTS`) is resolved: the string nodes that
   * would fold stay in the graph, so the prompt keeps the input the template types it into.
   */
  readonly keep: { text: boolean };
  /** The workflow's subgraph definitions by id: a node of such a type is an instance, not a class. */
  readonly subgraphs: ReadonlyMap<string, UiSubgraph>;
}

/** Records a warning (the same one twice counts once). */
export const warn = (ctx: Context, message: string, at: NodeAt): void => {
  if (!ctx.warnings.some((one) => one.node === at.node && one.message === message)) {
    ctx.warnings.push({ message, node: at.node, class: at.class });
  }
};

/** Records a refusal (the same one twice counts once: a node can be reached by several links). */
export const refuse = (ctx: Context, code: RefusalCode, message: string, at?: NodeAt): void => {
  const same = ctx.refusals.some(
    (one) => one.code === code && one.message === message && one.node === at?.node,
  );
  if (!same) {
    ctx.refusals.push({ code, message, ...at });
  }
};
