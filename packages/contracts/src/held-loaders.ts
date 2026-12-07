import type { InputSpec, NodeClassSpec, ObjectInfoFixture } from './adapter-object-info.ts';
import type { MemoryRole } from './memory.ts';

// What a loader is, read from the engine's node list and not guessed from a class name.
// A loader has a file input and an output that is no data. It either HOLDS (it takes no link, so its
// literal inputs key a part Onart reads once, by a load, and every job looks up) or is the engine's OWN (it takes a link at its
// load, so it reads its file inside the job that names it). Shared by infra (`makeHeldGraph`), the server (which derives the table
// once from the pinned node list), the templates and the adapters' tests (`checkGraph` refuses a hook or a torch compile).

/** What Onart does with a loader class: `hold` it as a part, or leave it to the engine (`own`). */
export type LoaderSide = 'hold' | 'own';

/** One loader class of the node list: what it does, the role of its part and the inputs that name a file. */
export interface LoaderRow {
  readonly side: LoaderSide;
  /** The role of the part it loads: its first output's (`roleOfOutput`). */
  readonly role: MemoryRole;
  /** The inputs that name a file, in the node's own order (a dynamic group's template included). */
  readonly files: readonly string[];
  /** The node stays in the graph as it is (our own node, which reads its part through `_held` itself) and may take links. */
  readonly kept?: true;
  /**
   * Set when the part rests in RAM and moves to the card only during its call (the node has no patcher a hold could place), so its one
   * place is the processor. Absent: the part is placed like a model, on the GPU.
   */
  readonly rests?: 'cpu';
  /**
   * Every input name of the class, set on the GGUF twins' rows only (`GGUF_TWINS`): the swap drops what the twin does not take
   * (`weight_dtype`, `device`). Another row has none, so the table of a list without the pack is what it was.
   */
  readonly inputs?: readonly string[];
}

/** The loader classes of an engine: only the rows that hold or run as the engine's own; every other class is no loader. */
export type LoaderTable = Readonly<Record<string, LoaderRow>>;

/**
 * The loader classes of our own nodes that hold a part without being a ComfyUI loader. `OnartCutout` holds the cut-out remover:
 * its `mode` is the part's key and its `image` is a link, and the node stays in the graph as it is. `OnartNobgCutout` holds the
 * nobg cut-out model of a file: its `model_name` is the file and the part's key, its `image` a link, and the node stays as it is.
 * Both rest in RAM (`rests: 'cpu'`).
 */
export const HELD_LOADERS: LoaderTable = {
  OnartCutout: { side: 'hold', role: 'cutout', files: [], kept: true, rests: 'cpu' },
  OnartNobgCutout: {
    side: 'hold',
    role: 'cutout',
    files: ['model_name'],
    kept: true,
    rests: 'cpu',
  },
};

/** Whether the part of the loader class `className` rests on the processor, as the held-loader table says. */
export const restsOnCpu = (className: string): boolean =>
  Object.hasOwn(HELD_LOADERS, className) && HELD_LOADERS[className]?.rests === 'cpu';

/**
 * The loaders the GGUF node pack has a twin for, by the class a graph names. `CheckpointLoaderSimple` has no
 * twin: a whole checkpoint in GGUF does not run.
 */
export const GGUF_TWINS: Readonly<Record<string, string>> = {
  UNETLoader: 'UnetLoaderGGUF',
  CLIPLoader: 'CLIPLoaderGGUF',
  DualCLIPLoader: 'DualCLIPLoaderGGUF',
  TripleCLIPLoader: 'TripleCLIPLoaderGGUF',
  QuadrupleCLIPLoader: 'QuadrupleCLIPLoaderGGUF',
};

/** The twin classes, for a list that is asked whether it has the pack. */
const TWIN_CLASSES: ReadonlySet<string> = new Set(Object.values(GGUF_TWINS));

/** Whether a node list has every twin class of the table: the GGUF files can then be drawn with. */
export const hasGgufTwins = (list: Pick<ObjectInfoFixture, 'specs'>): boolean =>
  [...TWIN_CLASSES].every((name) => Object.hasOwn(list.specs, name));

/** A node as a graph holds it. */
interface GraphNode {
  readonly class_type: string;
  readonly inputs: Readonly<Record<string, unknown>>;
}

/**
 * The node on its GGUF twin when its class has one in `table`, and a literal file input of it ends in `.gguf` (no case): the twin's
 * class and the inputs the twin takes (a loader with several files swaps when any of them is a GGUF). Any other node, and a node of a
 * table without the twin, is returned as it is. The one swap a job's graph, the parts a model needs, the load graph and the files a
 * model owns all read, so they name one class and one key.
 */
export const swapForGguf = <N extends GraphNode>(node: N, table: LoaderTable): N => {
  const twin = Object.hasOwn(GGUF_TWINS, node.class_type) ? GGUF_TWINS[node.class_type] : undefined;
  const row = twin !== undefined && Object.hasOwn(table, twin) ? table[twin] : undefined;
  const isGguf = (name: string): boolean => {
    const value = node.inputs[name];
    return typeof value === 'string' && value.toLowerCase().endsWith('.gguf');
  };
  if (twin === undefined || !row?.files.some(isGguf)) {
    return node;
  }
  const takes = row.inputs;
  return {
    ...node,
    class_type: twin,
    inputs:
      takes === undefined
        ? node.inputs
        : Object.fromEntries(Object.entries(node.inputs).filter(([name]) => takes.includes(name))),
  };
};

/**
 * Names a held loader's file input may take that are no file (the engine makes that part itself): such a loader has no model
 * part to hold and stays in the graph as it is.
 */
export const BUILT_IN_FILES: Readonly<Record<string, readonly string[]>> = {
  VAELoader: ['pixel_space'],
};

/**
 * Node classes a job graph may never contain: a hook (`CreateHookLora`, `SetClipHooks` …) or a torch compile makes
 * ComfyUI re-read a model file from disk (`samplers.py:1203`, `model_patcher.py:440`), which the held parts forbid.
 */
export const REFUSED_NODE_PATTERNS: readonly RegExp[] = [/Hook/, /^TorchCompile/];

/**
 * Why a node class may not be in a job graph, or `undefined` when it may: only a refused pattern. A loader is never refused for
 * its name. The one rule the graph checks and the template repo test share.
 */
export const refusedNodeReason = (nodeClass: string): string | undefined =>
  REFUSED_NODE_PATTERNS.some((pattern) => pattern.test(nodeClass))
    ? `${nodeClass} may make ComfyUI re-read a model file (hooks and torch compile are refused)`
    : undefined;

/** The role of a part by its loader's first output type, for the types that have a word of their own. */
const ROLE_OF_TYPE: Readonly<Record<string, MemoryRole>> = {
  MODEL: 'diffusion',
  CLIP: 'textEncoder',
  VAE: 'vae',
  UPSCALE_MODEL: 'upscaler',
  BACKGROUND_REMOVAL: 'cutout',
};

/**
 * The role of a part whose loader's first output is of `type`: five types have a word of their own; any other is its own name in
 * camel case (`CONTROL_NET` → `controlNet`), so a new engine's output type brings its role and no list grows.
 */
export const roleOfOutput = (type: string): MemoryRole =>
  ROLE_OF_TYPE[type] ??
  type
    .toLowerCase()
    .replace(/_+([a-z0-9])/g, (_match, char: string) => char.toUpperCase())
    .replace(/[^A-Za-z0-9_]/g, '');

/** What a graph carries as data, never a model in memory: a loader with such outputs only is a reader of files, not of models. */
const DATA_OUTPUTS: ReadonlySet<string> = new Set([
  'IMAGE',
  'MASK',
  'AUDIO',
  'VIDEO',
  'LATENT',
  'CONDITIONING',
  'STRING',
  'INT',
]);

/** The types of an input that hold a value and no link. */
const WIDGETS: ReadonlySet<string> = new Set(['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO']);

interface Seen {
  readonly name: string;
  readonly spec: InputSpec;
}

/** A dynamic group's template: its inputs, either directly or under `input`. */
type Template = NodeClassSpec['input'] & { readonly input?: NodeClassSpec['input'] };

/** Every input of a class in its own order, a dynamic group's template included (its inputs are the group's rows). */
const inputsOf = (input: Record<string, InputSpec> | undefined): Seen[] =>
  Object.entries(input ?? {}).flatMap(([name, spec]): Seen[] => {
    const template = spec[1]?.template as Template | undefined;
    const nested = template?.input ?? template;
    return [
      { name, spec },
      ...(nested === undefined ? [] : [...inputsOf(nested.required), ...inputsOf(nested.optional)]),
    ];
  });

/** The choices of a combo input in either form: a legacy list or `COMBO` + `options`. */
export function comboChoices(spec: InputSpec): readonly unknown[] | undefined {
  const [type, options] = spec;
  if (Array.isArray(type)) {
    return type as unknown[];
  }
  const listed: unknown = options?.options;
  return type === 'COMBO' && Array.isArray(listed) ? (listed as unknown[]) : undefined;
}

/** Whether an input takes a link: its type is no widget (and no dynamic group of the node API). */
const isLinkInput = (spec: InputSpec): boolean => {
  const [type] = spec;
  return typeof type === 'string' && !WIDGETS.has(type) && !type.startsWith('COMFY_');
};

/**
 * What a class of the node list is as a loader, or `undefined` when it is none. A file input is a combo with no choice in the
 * list (`capture` takes it on empty folders) or only choices the engine makes itself (`BUILT_IN_FILES`); a loader has one and an
 * output that is not data. It holds when it takes no link, else it is the engine's own. A hook or torch compile class is no row:
 * `refusedNodeReason` has it first.
 */
export const loaderRowOf = (className: string, spec: NodeClassSpec): LoaderRow | undefined => {
  const outputs = spec.output;
  const made = BUILT_IN_FILES[className] ?? [];
  const seen = [...inputsOf(spec.input.required), ...inputsOf(spec.input.optional)];
  const files = seen
    .filter(({ spec: one }) => {
      const choices = comboChoices(one);
      return choices?.every((choice) => made.includes(String(choice))) === true;
    })
    .map(({ name }) => name);
  const first = outputs.find((type) => !DATA_OUTPUTS.has(type));
  if (files.length === 0 || first === undefined || refusedNodeReason(className) !== undefined) {
    return undefined;
  }
  const linked = seen.some(({ spec: one }) => isLinkInput(one));
  return {
    side: linked ? 'own' : 'hold',
    role: roleOfOutput(first),
    files,
    ...(TWIN_CLASSES.has(className) ? { inputs: seen.map(({ name }) => name) } : {}),
  };
};

/**
 * The loaders of the node list: a row per class that holds or is the engine's own, plus our own `HELD_LOADERS`. The pinned list
 * is captured on empty folders, so a capture taken with files in them would turn a loader into a plain class and the table's
 * test fails loudly.
 */
export const loaderTableOf = (fixture: Pick<ObjectInfoFixture, 'specs'>): LoaderTable => ({
  ...Object.fromEntries(
    Object.entries(fixture.specs).flatMap(([className, spec]) => {
      const row = loaderRowOf(className, spec);
      return row === undefined ? [] : [[className, row] as const];
    }),
  ),
  ...HELD_LOADERS,
});
