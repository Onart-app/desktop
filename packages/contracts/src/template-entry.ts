import { z } from 'zod';

import { ManifestSchema, ModeNameSchema, modeInputs } from './manifest.ts';
import { compareNodeIds, NodeIdSchema, TemplateBindingsSchema } from './template-bindings.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { ManifestMode } from './manifest.ts';
import type { TemplateBindings, TemplateSlot } from './template-bindings.ts';

const InputValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.tuple([z.string(), z.int().nonnegative()]),
]);

/** An API-format graph: node id → class and inputs (values or `[id, output]` links). */
const GraphSchema = z.record(
  NodeIdSchema,
  z.strictObject({ class_type: z.string().min(1), inputs: z.record(z.string(), InputValueSchema) }),
);

const OUTPUT_CLASSES = ['SaveImage', 'PreviewImage'];

/** The sha256 (hex) a graph is pinned by. */
const GraphShaSchema = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * The graph of one mode that is not the entry's own: an edit template of a model the entry already has, converted as it stands (its
 * pictures wired in), with its own bindings and the sha256 of its canonical JSON.
 */
export const ModeGraphSchema = z.strictObject({
  /** The name of the template the graph was converted from: one template joins an entry once. */
  template: z.string().min(1),
  graph: GraphSchema,
  bindings: TemplateBindingsSchema,
  graphSha256: GraphShaSchema,
});
/** The graph of one mode that is not the entry's own. */
export type ModeGraph = z.infer<typeof ModeGraphSchema>;

/**
 * One catalog entry of the template adapter: the manifest (with `catalog.source: 'template'`), the converted
 * ComfyUI API graph, the bindings and the sha256 of the graph's canonical JSON. Built by the template catalog from the templates
 * index and stored under the data folder; the seed entries ship in the template package.
 */
export const TemplateEntrySchema = z
  .strictObject({
    manifest: ManifestSchema,
    graph: GraphSchema,
    bindings: TemplateBindingsSchema,
    /** sha256 (hex) of {@link canonicalGraph}: the golden test pins it with the manifest `version`. */
    graphSha256: GraphShaSchema,
    /**
     * The modes that run a graph of their own: a mode named here builds from its graph and bindings instead of the entry's, with the
     * same files, prompt, sampling and size. Absent for an entry whose modes are all the recipes' on the one graph. Adding a mode here
     * moves neither the entry's graph hash nor its version.
     */
    graphs: z.record(ModeNameSchema, ModeGraphSchema).optional(),
  })
  .superRefine((entry, ctx) => {
    for (const message of entryIssues(entry)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });
/** One catalog entry of the template adapter. */
export type TemplateEntry = z.infer<typeof TemplateEntrySchema>;
/** Every `[node, input]` the bindings name; `size` marks the inputs that may hold a link (a size read from a picture). */
function boundSlots(
  bindings: TemplateBindings,
): { name: string; node: string; input: string; size?: true }[] {
  const named = (name: string, slot: TemplateSlot | undefined, size?: true) =>
    slot === undefined
      ? []
      : [{ name, node: slot.node, input: slot.input, ...(size === undefined ? {} : { size }) }];
  return [
    ...named('positive', bindings.positive),
    ...named('negative', bindings.negative),
    ...named('seed', bindings.seed),
    ...named('steps', bindings.steps),
    ...named('cfg', bindings.cfg),
    ...named('sampler', bindings.sampler),
    ...named('scheduler', bindings.scheduler),
    ...bindings.size.flatMap((size) => [
      ...named('width', { node: size.node, input: size.width }, true),
      ...named('height', { node: size.node, input: size.height }, true),
      ...(size.batch === undefined ? [] : named('batch', { node: size.node, input: size.batch })),
    ]),
    ...Object.entries(bindings.files).flatMap(([role, slot]) => named(`files.${role}`, slot)),
  ];
}

interface EntryParts {
  manifest: z.infer<typeof ManifestSchema>;
  graph: ComfyGraph;
  bindings: TemplateBindings;
  graphs?: Readonly<Record<string, { graph: ComfyGraph; bindings: TemplateBindings }>> | undefined;
}

/** The bindings name real inputs of real nodes that hold a value (not a link), each slot once, and the output is an image output. */
function bindingIssues({ graph, bindings }: EntryParts): string[] {
  const output = graph[bindings.output];
  const issues =
    output !== undefined && OUTPUT_CLASSES.includes(output.class_type)
      ? []
      : [`bindings.output ${bindings.output} is not a SaveImage or PreviewImage node`];
  const seen = new Map<string, string>();
  for (const { name, node, input, size } of boundSlots(bindings)) {
    const value = graph[node]?.inputs[input];
    if (graph[node] === undefined || !(input in graph[node].inputs)) {
      issues.push(`bindings.${name}: node ${node} has no input ${input}`);
    } else if (Array.isArray(value) && size === undefined) {
      issues.push(`bindings.${name}: input ${input} of node ${node} is a link, not a value`);
    }
    const key = `${node}:${input}`;
    const first = seen.get(key);
    if (first !== undefined) {
      issues.push(
        `bindings.${name} and bindings.${first} are the same input ${input} of node ${node}`,
      );
    }
    seen.set(key, name);
  }
  return issues;
}

/**
 * The knobs of the bindings land on real inputs: values for a slot, a link for a splice. The entry's own bindings have one entry per
 * manifest knob; the bindings of a mode's own graph may have fewer (a graph without the node the knob sits on).
 */
function knobIssues({ manifest, graph, bindings }: EntryParts, own: boolean): string[] {
  const named = Object.keys(manifest.knobs ?? {}).sort();
  const bound = Object.keys(bindings.knobs ?? {}).sort();
  if (own ? named.join() !== bound.join() : bound.some((name) => !named.includes(name))) {
    return [
      `bindings.knobs (${bound.join()}) must have ${own ? 'one entry per' : 'only'} manifest knob (${named.join()})`,
    ];
  }
  return Object.entries(bindings.knobs ?? {}).flatMap(([name, binding]) => {
    if ('splice' in binding) {
      const { at } = binding.splice;
      return Array.isArray(graph[at.node]?.inputs[at.input])
        ? []
        : [`bindings.knobs.${name}: ${at.node}.${at.input} must be a link to splice after`];
    }
    return binding.slots.flatMap(({ node, input }) => {
      const value = graph[node]?.inputs[input];
      return value === undefined || Array.isArray(value)
        ? [`bindings.knobs.${name}: node ${node} has no value at ${input}`]
        : [];
    });
  });
}

/** Every node the recipe anchors name. */
function anchoredNodes(recipe: NonNullable<TemplateBindings['recipe']>): string[] {
  return [
    recipe.latent.node,
    recipe.vae.node,
    recipe.picture.node,
    ...[recipe.strength, recipe.refs, recipe.device].flatMap((one) =>
      one === undefined ? [] : [one.node],
    ),
  ];
}

/** The graph and bindings that build a mode, and whether the recipes act on them: false when the graph takes its own pictures. */
export function modeParts(
  entry: Pick<EntryParts, 'graph' | 'bindings' | 'graphs'>,
  mode: string,
): { graph: ComfyGraph; bindings: TemplateBindings; recipes: boolean } {
  const own = entry.graphs?.[mode];
  if (own !== undefined) {
    return { graph: own.graph, bindings: own.bindings, recipes: false };
  }
  const { bindings } = entry;
  return {
    graph: entry.graph,
    bindings,
    recipes: bindings.pictures === undefined && bindings.images === undefined,
  };
}

/** A mode that builds from a graph with its own pictures finds a slot for each of the pictures it takes. */
function pictureIssues(name: string, mode: ManifestMode, bindings: TemplateBindings): string[] {
  const inputs = modeInputs(mode);
  const pictures = bindings.pictures;
  const missing = [
    ...((pictures?.refs?.length ?? 0) < inputs.refs.max ? ['pictures.refs'] : []),
    ...(inputs.init && pictures?.init === undefined ? ['pictures.init'] : []),
    ...(inputs.mask && pictures?.mask === undefined ? ['pictures.mask'] : []),
    ...Object.entries(inputs.images)
      .filter(([input, { max }]) => (bindings.images?.[input]?.length ?? 0) < max)
      .map(([input]) => `images.${input}`),
  ];
  return missing.map((one) => `mode ${name} needs bindings.${one}`);
}

/** What a mode that the recipes act on needs among the anchors: a start image a strength, references the encoder's picture slots. */
function anchorIssues(
  name: string,
  mode: ManifestMode,
  recipe: TemplateBindings['recipe'],
): string[] {
  const inputs = modeInputs(mode);
  const missing = [
    ...(inputs.init && recipe === undefined ? ['recipe'] : []),
    ...(inputs.init && !inputs.mask && recipe?.strength === undefined ? ['recipe.strength'] : []),
    ...(inputs.refs.max > 0 && recipe?.refs === undefined ? ['recipe.refs'] : []),
  ];
  return missing.map((one) => `mode ${name} needs bindings.${one}`);
}

/**
 * The recipe anchors name nodes of the graph, and every mode that takes a picture has what it acts on: through the recipes the anchors,
 * on a graph with pictures of its own the slots it takes them in.
 */
function recipeIssues(entry: EntryParts): string[] {
  const { manifest, graph, bindings } = entry;
  const { recipe } = bindings;
  const issues = (recipe === undefined ? [] : anchoredNodes(recipe))
    .filter((node) => graph[node] === undefined)
    .map((node) => `bindings.recipe: node ${node} is not in the graph`);
  for (const [name, mode] of Object.entries(manifest.modes)) {
    const parts = modeParts(entry, name);
    issues.push(
      ...(parts.recipes
        ? anchorIssues(name, mode, recipe)
        : pictureIssues(name, mode, parts.bindings)),
    );
  }
  return issues;
}

/** The graphs of single modes: each is the graph of a mode the manifest has, with real bindings on its own graph and files the entry holds. */
function graphsIssues(entry: EntryParts): string[] {
  return Object.entries(entry.graphs ?? {}).flatMap(([name, own]) => {
    const parts = { manifest: entry.manifest, graph: own.graph, bindings: own.bindings };
    const roles = Object.keys(entry.manifest.sources ?? {});
    return [
      ...(name in entry.manifest.modes ? [] : [`graphs.${name} is not a mode of the manifest`]),
      ...bindingIssues(parts),
      ...knobIssues(parts, false),
      ...Object.keys(own.bindings.files)
        .filter((role) => !roles.includes(role))
        .map((role) => `graphs.${name}: bindings.files.${role} is not a source role of the entry`),
    ];
  });
}

/** The clip output the encoder half of a LoRA is spliced into: a node of the graph, and present when the manifest says it takes the half. */
function clipIssues(entry: EntryParts): string[] {
  const { clip } = entry.bindings;
  const issues: string[] = [];
  if (clip !== undefined && entry.graph[clip.node] === undefined) {
    issues.push(`bindings.clip: node ${clip.node} is not in the graph`);
  }
  if (entry.manifest.loras?.encoder === true && clip === undefined) {
    issues.push('manifest.loras.encoder needs bindings.clip: nowhere to splice the encoder half');
  }
  return issues;
}

/** What ties the parts of an entry together: a template manifest, bindings on real inputs, one file slot per source role. */
function entryIssues(entry: EntryParts): string[] {
  const issues = [
    ...bindingIssues(entry),
    ...knobIssues(entry, true),
    ...recipeIssues(entry),
    ...graphsIssues(entry),
  ];
  const source = entry.manifest.catalog?.source;
  if (source !== 'template' && source !== 'local') {
    issues.unshift('manifest.catalog.source must be "template" or "local"');
  }
  const { model } = entry.bindings;
  if (model !== undefined && entry.graph[model.node] === undefined) {
    issues.push(`bindings.model: node ${model.node} is not in the graph`);
  }
  if (entry.manifest.loras !== undefined && model === undefined) {
    issues.push('manifest.loras needs bindings.model: nowhere to splice the LoRA chain');
  }
  issues.push(...clipIssues(entry));
  const roles = Object.keys(entry.manifest.sources ?? {}).sort();
  const bound = Object.keys(entry.bindings.files).sort();
  if (roles.join() !== bound.join()) {
    issues.push(
      `bindings.files (${bound.join()}) must have one slot per source role (${roles.join()})`,
    );
  }
  return issues;
}

/**
 * The graph as canonical JSON: node ids sorted by their numeric segments, input names sorted, links kept as arrays. Equal graphs
 * print equal; the importer and the golden test hash this text.
 */
export function canonicalGraph(graph: ComfyGraph): string {
  const sorted = Object.fromEntries(
    Object.keys(graph)
      .sort(compareNodeIds)
      .map((id) => {
        const node = graph[id];
        return [
          id,
          {
            class_type: node?.class_type,
            inputs: Object.fromEntries(
              Object.entries(node?.inputs ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)),
            ),
          },
        ];
      }),
  );
  return JSON.stringify(sorted);
}
