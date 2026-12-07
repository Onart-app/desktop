/**
 * The modes a built entry offers: what its graph can do by the recipes over its anchors. A mode is offered when the
 * anchors it needs are there and the graph the recipes make for it passes the node list; no model is named. A run marks a mode
 * (`recommended`), it never gates one.
 */
import {
  applyRecipes,
  checkGraph,
  idsAbove,
  modeInputs,
  TemplateEntrySchema,
} from '@onart/contracts';

import { anchorsOf } from './bind-recipe.ts';
import { takesImage } from './select.ts';

import type {
  ComfyGraph,
  Manifest,
  ManifestMode,
  RecipeAnchors,
  RecipeJob,
  ResolvedImage,
  TemplateBindings,
  TemplateEntry,
} from '@onart/contracts';
import type { NodeSpecs } from './bind-read.ts';
import type { CatalogOverlay } from './review.ts';

/** What the modes read of an entry. */
export interface ModeParts {
  readonly manifest: Pick<Manifest, 'id' | 'defaults' | 'profiles'>;
  readonly graph: ComfyGraph;
  readonly bindings: TemplateBindings;
}

/** The img2img strength offered until a run moves it: measured on the first model that had the mode. */
const DEFAULT_STRENGTH = 0.65;

/** The names and labels of the modes the recipes make. */
const T2I: ManifestMode = { label: 'Text to image' };

/** Classes the recipes cannot do without and every engine has: a list without them is a reduced capture, not the engine's. */
const ALWAYS_LISTED = ['LoadImage', 'VAEEncode'] as const;

/**
 * Refuses a node list that is not the engine's whole one, over which every mode's graph would be refused and an entry would lose its
 * modes.
 * @throws {Error} when `specs` lacks a class every engine has.
 */
export function requireWholeNodeList(specs: NodeSpecs): void {
  const missing = ALWAYS_LISTED.filter((name) => specs[name] === undefined);
  if (missing.length > 0) {
    throw new Error(`not the engine's whole node list: it lacks ${missing.join(', ')}`);
  }
}

/**
 * The modes the anchors allow, in their conventional names (a name is only a label): `t2i` always, then `edit` where the encoder has picture
 * slots and also sizes its own latent, `ref` where it has picture slots, `img2img` where a strength lands and `inpaint` where the
 * picture can be pasted back. `overlay` lays what a run found over a mode that exists (a mark, a better strength); it adds none.
 */
export function modesOf(
  anchors: RecipeAnchors,
  overlay: Readonly<Record<string, Partial<ManifestMode>>> = {},
): Record<string, ManifestMode> {
  const { refs } = anchors;
  const slots = refs?.slots.length ?? 0;
  const made: Record<string, ManifestMode> = {
    t2i: T2I,
    ...(refs === undefined
      ? {}
      : {
          ...(refs.latent === undefined || refs.resolution === undefined
            ? {}
            : {
                edit: {
                  label: 'Edit',
                  refs: { min: 1, max: slots },
                  size: 'firstRef',
                  grid: refs.resolution.step,
                },
              }),
          ref: { label: 'References', refs: { min: 1, max: slots } },
        }),
    ...(anchors.strength === undefined
      ? {}
      : { img2img: { label: 'Image to image', strength: DEFAULT_STRENGTH } }),
    inpaint: {
      label: 'Edit an area',
      // in the schema's key order, so a stored entry reads the same as what is made here
      ...(slots > 1 ? { refs: { min: 0, max: slots - 1 } } : {}),
      init: true,
      mask: true,
      size: 'init',
    },
  };
  return Object.fromEntries(
    Object.entries(made).map(([name, mode]) => [name, { ...mode, ...overlay[name] }]),
  );
}

const hex = (digit: number): string => digit.toString(16).padStart(2, '0').repeat(32);

/** A picture as core would hand it over, of the given size. */
const picture = (index: number, size: { width: number; height: number }): ResolvedImage => ({
  ref: `ast_00000000${String(index)}0`,
  sha256: hex(index),
  path: `E:\\check\\picture-${String(index)}.png`,
  ...size,
});

const SIZE = { width: 1024, height: 1024 };

/** The jobs a mode's graph is checked with: one per shape the recipes build (inpainting: plain, off the grid, past the limits). */
function checkJobs(inputs: ReturnType<typeof modeInputs>, steps: number): RecipeJob[] {
  const job: RecipeJob = {
    ...SIZE,
    steps,
    refs: inputs.refs.min > 0 ? [picture(1, SIZE)] : [],
    ...(inputs.init ? { init: picture(2, SIZE) } : {}),
    ...(inputs.mask ? { mask: picture(3, SIZE) } : {}),
  };
  const box = { width: 1024, height: 1024, left: 12, top: 8 };
  return inputs.mask
    ? [
        job,
        { ...job, init: picture(2, { width: 1000, height: 1008 }), draw: box },
        { ...job, init: picture(2, { width: 3000, height: 2000 }), draw: { ...box, scaled: true } },
      ]
    : [job];
}

/** Whether the recipes make a graph the node list takes, for every shape of the mode. */
function runs(
  parts: ModeParts,
  anchors: RecipeAnchors,
  mode: ManifestMode,
  specs: NodeSpecs,
): boolean {
  const inputs = modeInputs(mode);
  const { longSide } = parts.manifest.profiles.standard;
  const runtimeChoices = new Set([
    'LoadImage.image',
    ...Object.values(parts.bindings.files).map(
      (slot) => `${parts.graph[slot.node]?.class_type ?? ''}.${slot.input}`,
    ),
  ]);
  return checkJobs(inputs, parts.manifest.defaults.steps).every((job) => {
    const graph: ComfyGraph = structuredClone(parts.graph);
    try {
      applyRecipes(graph, anchors, job, { inputs, ids: idsAbove(graph), areaSide: longSide });
    } catch {
      return false; // the recipe could not be laid on this graph: the mode is not offered
    }
    return checkGraph(graph, specs, { runtimeChoices }).length === 0;
  });
}

/**
 * The modes an entry offers: {@link modesOf} less those whose graph the node list refuses (`note` hears each, with the first
 * reason). `t2i` is always there. A graph with no anchors offers `t2i` alone.
 * @throws {Error} over a list that is not the engine's whole one ({@link requireWholeNodeList}).
 */
export function offeredModes(
  parts: ModeParts,
  anchors: RecipeAnchors | undefined,
  specs: NodeSpecs,
  options: {
    readonly overlay?: Readonly<Record<string, Partial<ManifestMode>>>;
    readonly note?: (line: string) => void;
  } = {},
): Record<string, ManifestMode> {
  requireWholeNodeList(specs);
  if (anchors === undefined) {
    return { t2i: T2I };
  }
  return Object.fromEntries(
    Object.entries(modesOf(anchors, options.overlay)).filter(([name, mode]) => {
      const fits = name === 't2i' || runs(parts, anchors, mode, specs);
      if (!fits) {
        options.note?.(
          `mode ${name} of ${parts.manifest.id} is left out: the node list refuses its graph`,
        );
      }
      return fits;
    }),
  );
}

/**
 * What {@link withRecipes} reads of a build (its `overlay` and `note`): the overlay row of the entry's template says how a mode reads on the model's card (the
 * references it names), and `note` hears the modes the node list refuses.
 */
export function recipeOptionsOf(
  build: { readonly overlay: CatalogOverlay; readonly note?: (line: string) => void },
  entry: Pick<TemplateEntry, 'manifest'>,
): Parameters<typeof offeredModes>[3] {
  return {
    overlay: build.overlay[entry.manifest.catalog?.template?.name ?? '']?.modes ?? {},
    ...(build.note === undefined ? {} : { note: build.note }),
  };
}

/**
 * The stored entry with the anchors and modes of its own graph, read again over the node list: pure, so a refresh runs it over every
 * stored version without moving its graph, hash, version or files (as `withLoraBlock` does). `stored` itself when it already has
 * them, or when its graph has no place for the recipes: a graph that takes pictures of its own (an edit template) has its modes from
 * them, and the modes that run a graph of their own stay as they are.
 */
export function withRecipes(
  stored: TemplateEntry,
  specs: NodeSpecs,
  options: Parameters<typeof offeredModes>[3] = {},
): TemplateEntry {
  const anchors = takesImage(stored.graph)
    ? undefined
    : anchorsOf(stored.graph, stored.bindings, specs);
  if (anchors === undefined) {
    return stored;
  }
  const own = Object.entries(stored.manifest.modes).filter(
    ([name]) => name in (stored.graphs ?? {}),
  );
  const modes = { ...offeredModes(stored, anchors, specs, options), ...Object.fromEntries(own) };
  return JSON.stringify([stored.bindings.recipe, stored.manifest.modes]) ===
    JSON.stringify([anchors, modes])
    ? stored
    : TemplateEntrySchema.parse({
        ...stored,
        manifest: { ...stored.manifest, modes },
        bindings: { ...stored.bindings, recipe: anchors },
      });
}

/**
 * The stored entry with the anchors and modes of `from`, the same graph built later (the seed that ships with the app): for a stored
 * entry that predates them. `stored` itself when it has them already or `from` has none. The version and files stay, as in
 * `withLoraBlock`.
 */
export function withRecipeBlock(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { recipe } = from.bindings;
  return stored.bindings.recipe !== undefined || recipe === undefined
    ? stored
    : {
        ...stored,
        manifest: { ...stored.manifest, modes: from.manifest.modes },
        bindings: { ...stored.bindings, recipe },
      };
}
