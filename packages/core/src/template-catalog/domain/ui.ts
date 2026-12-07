/**
 * The UI workflow format of ComfyUI's templates, as far as the converter reads it: nodes with
 * `widgets_values`, links as arrays (top level) or objects (subgraphs), and `definitions.subgraphs`. `scopesOf` turns a workflow
 * into a tree of scopes, one for the top graph and one per subgraph instance, so the converter flattens one level.
 */

/** The model a loader node names (`properties.models`). */
export interface ModelRef {
  readonly name: string;
  readonly url: string;
  readonly directory: string;
}

/** The folders a model's main weights sit in. */
const MAIN_FOLDERS = ['diffusion_models', 'checkpoints', 'unet'] as const;

/**
 * The model a template's main weights are: the first model any node (top graph or subgraph) names under a loader folder of diffusion
 * weights. Read from the file alone, so a template the converter refuses still has one. `undefined` when it names none.
 */
export function mainModelOf(ui: UiWorkflow): ModelRef | undefined {
  const nodes = [
    ...(ui.nodes ?? []),
    ...(ui.definitions?.subgraphs ?? []).flatMap((one) => one.nodes ?? []),
  ];
  return nodes
    .flatMap((node) => node.properties?.models ?? [])
    .find((model) => (MAIN_FOLDERS as readonly string[]).includes(model.directory));
}

/** One input of a UI node: modern files list every widget here with `widget: {name}`; `link` is null when unlinked. */
export interface UiInput {
  readonly name: string;
  readonly link?: number | null;
  readonly widget?: { readonly name: string };
  /** The socket's type (`MODEL`, `LATENT`, …): a bypassed node passes on the input of its output's type. */
  readonly type?: string;
}

/** One node of a UI workflow. */
export interface UiNode {
  readonly id: number;
  readonly type: string;
  /** The name the template's author gave the node, when it differs from the class's. */
  readonly title?: string;
  /** 0 normal, 2 muted, 4 bypassed. */
  readonly mode?: number;
  readonly widgets_values?: unknown;
  readonly inputs?: readonly UiInput[];
  readonly properties?: { readonly models?: readonly ModelRef[]; readonly proxyWidgets?: unknown };
}

/** A UI workflow's link, normalised: `[id, origin_id, origin_slot, target_id, target_slot, type]` or the object form. */
export interface UiLink {
  readonly id: number;
  readonly origin: number;
  readonly originSlot: number;
  readonly target: number;
  readonly targetSlot: number;
}

type RawLink =
  | readonly [number, number, number, number, number, ...unknown[]]
  | {
      readonly id: number;
      readonly origin_id: number;
      readonly origin_slot: number;
      readonly target_id: number;
      readonly target_slot: number;
    };

/** A subgraph definition (`definitions.subgraphs[]`). */
export interface UiSubgraph {
  readonly id: string;
  readonly name?: string;
  readonly inputs?: readonly { readonly name: string; readonly type?: string }[];
  readonly outputs?: readonly { readonly name: string; readonly type?: string }[];
  readonly nodes?: readonly UiNode[];
  readonly links?: readonly RawLink[];
}

/** A UI workflow file (the part the converter reads). */
export interface UiWorkflow {
  readonly nodes?: readonly UiNode[];
  readonly links?: readonly RawLink[];
  readonly definitions?: { readonly subgraphs?: readonly UiSubgraph[] };
  readonly extra?: { readonly groupNodes?: unknown };
}

const normalise = (link: RawLink): UiLink =>
  'id' in link
    ? {
        id: link.id,
        origin: link.origin_id,
        originSlot: link.origin_slot,
        target: link.target_id,
        targetSlot: link.target_slot,
      }
    : {
        id: link[0],
        origin: link[1],
        originSlot: link[2],
        target: link[3],
        targetSlot: link[4],
      };

/** The id the subgraph's input node and output node carry in a subgraph's links. */
export const SUBGRAPH_INPUT = -10;
/** The id the subgraph's output node carries in a subgraph's links. */
export const SUBGRAPH_OUTPUT = -20;

/** One scope: the top graph or one subgraph instance. */
export interface Scope {
  /** `''` for the top graph, `<outerId>:` for an instance. */
  readonly prefix: string;
  readonly nodes: ReadonlyMap<number, UiNode>;
  readonly links: ReadonlyMap<number, UiLink>;
  /** The subgraph the scope is an instance of, with the outer node and the scope the node lives in. */
  readonly instance?: {
    readonly subgraph: UiSubgraph;
    readonly node: UiNode;
    readonly outer: Scope;
  };
}

/** A scope over `nodes` and `links`. */
export function makeScope(
  prefix: string,
  nodes: readonly UiNode[] | undefined,
  links: readonly RawLink[] | undefined,
  instance?: Scope['instance'],
): Scope {
  return {
    prefix,
    nodes: new Map((nodes ?? []).map((node) => [node.id, node])),
    links: new Map((links ?? []).map((raw) => normalise(raw)).map((link) => [link.id, link])),
    ...(instance === undefined ? {} : { instance }),
  };
}

/** The widget values of a node as an array (`null`, absent → none). */
export const widgetValues = (node: UiNode): readonly unknown[] | undefined => {
  const values = node.widgets_values;
  if (values === undefined || values === null) {
    return [];
  }
  return Array.isArray(values) ? (values as unknown[]) : undefined;
};
