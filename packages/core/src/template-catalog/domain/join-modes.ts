/**
 * An edit template of a model the catalog already has joins that entry as one more mode: the model's own row
 * edits, instead of a second row of the same weights. The entry's graph, hash, version and files stay, so its frames keep their keys; the
 * template's graph is stored beside as the graph of its own mode.
 */
import { catalogRoleKind, modeInputs, TemplateEntrySchema } from '@onart/contracts';

import { boxesOf } from './picture-modes.ts';

import type {
  ComfyGraph,
  KnobBinding,
  Manifest,
  ManifestMode,
  TemplateBindings,
  TemplateEntry,
} from '@onart/contracts';

/** Whether a role holds the model's own weights: the files that say two entries are one model. */
const isWeights = (entry: TemplateEntry, role: string): boolean => {
  const kind = catalogRoleKind(entry.manifest.catalog ?? {}, role);
  return kind === 'diffusion' || kind === 'checkpoint';
};

/** The sha256 of a role's default variant. */
const defaultSha = (manifest: Manifest, role: string): string | undefined => {
  const source = manifest.sources?.[role];
  return source?.variants.find((variant) => variant.id === source.default)?.sha256;
};

/**
 * Whether the template's files are the target's: every role it names the target has, and the model's own weights are the very file
 * (some variant of the target's role has its sha256). Another encoder or VAE file of the same role is fine, the job loads the target's.
 */
function sameModel(target: TemplateEntry, entry: TemplateEntry): boolean {
  const roles = Object.keys(entry.manifest.sources ?? {});
  const weights = roles.filter((role) => isWeights(entry, role));
  return (
    weights.length > 0 &&
    roles.every((role) => target.manifest.sources?.[role] !== undefined) &&
    weights.every((role) => {
      const sha = defaultSha(entry.manifest, role);
      return (
        sha !== undefined &&
        target.manifest.sources?.[role]?.variants.some((variant) => variant.sha256 === sha) === true
      );
    })
  );
}

/** Whether the template runs at the sampling the target's defaults give: a graph built for other steps or cfg (a distilled one) is its own model. */
const sameSampling = (target: TemplateEntry, entry: TemplateEntry): boolean => {
  const [a, b] = [target.manifest.defaults, entry.manifest.defaults];
  return (
    a.steps === b.steps && a.cfg === b.cfg && a.sampler === b.sampler && a.scheduler === b.scheduler
  );
};

/** Whether a graph's bindings take a manifest's LoRA chain: a model output to chain after, and the clip when a LoRA has an encoder half. */
const takesLoras = (loras: Manifest['loras'], bindings: TemplateBindings): boolean =>
  loras === undefined ||
  (bindings.model !== undefined && (loras.encoder !== true || bindings.clip !== undefined));

/** Whether the template's graph can take what the target's manifest promises of every mode: its LoRA chain, and a seed. */
const takesWhatTargetPromises = (target: TemplateEntry, entry: TemplateEntry): boolean =>
  takesLoras(target.manifest.loras, entry.bindings) &&
  (!target.manifest.features.seed || entry.bindings.seed !== undefined);

/** What a mode takes, as the kind of picture work it is: the panel tells modes apart by it, so two of one kind are one. */
const kindOf = (mode: ManifestMode): string => {
  const taken = modeInputs(mode);
  return [taken.refs.max > 0, taken.init, taken.mask, ...Object.keys(taken.images).toSorted()].join(
    '|',
  );
};

/** Whether the template is the target's model: another entry with its weights, its sampling and a graph that takes what the target promises. */
const isSameModel = (target: TemplateEntry, entry: TemplateEntry): boolean =>
  target.manifest.id !== entry.manifest.id &&
  sameModel(target, entry) &&
  sameSampling(target, entry) &&
  takesWhatTargetPromises(target, entry);

/** The knobs of the target the template's graph has too, by name: the same input of a node of the same class, wherever it sits. */
function sharedKnobs(target: TemplateEntry, graph: ComfyGraph): Record<string, KnobBinding> {
  const shared: Record<string, KnobBinding> = {};
  for (const [name, binding] of Object.entries(target.bindings.knobs ?? {})) {
    if ('splice' in binding) {
      continue;
    }
    const slots = binding.slots.flatMap(({ node, input }) => {
      const cls = target.graph[node]?.class_type;
      return Object.entries(graph).flatMap(([id, one]) =>
        one.class_type === cls && input in one.inputs && !Array.isArray(one.inputs[input])
          ? [{ node: id, input }]
          : [],
      );
    });
    if (slots.length > 0) {
      shared[name] = { slots };
    }
  }
  return shared;
}

/** The first of `name`, `name-2`, `name-3`, … that the modes do not have. */
function freeName(modes: Readonly<Record<string, ManifestMode>>, name: string): string {
  let free = name;
  for (let number = 2; free in modes; number += 1) {
    free = `${name}-${String(number)}`;
  }
  return free;
}

/**
 * The target with the template's mode joined, or `undefined` when the template is another model (its own weights, its own sampling,
 * a chain the target's LoRAs cannot take). `target` itself when there is nothing to add: the template joined before (it joins once; a
 * later change of its graph does not move a stored mode's pictures) or the target already has a mode of that kind, which is read from its graph by
 * the recipes. The target's graph, hash, version and files never move.
 */
export function joinInto(
  target: TemplateEntry,
  entry: TemplateEntry,
  made: { readonly name: string; readonly mode: ManifestMode },
): TemplateEntry | undefined {
  const template = entry.manifest.catalog?.template?.name ?? '';
  if (!isSameModel(target, entry)) {
    return undefined;
  }
  const joined = Object.values(target.graphs ?? {}).some((one) => one.template === template);
  const same = Object.values(target.manifest.modes).some(
    (mode) => kindOf(mode) === kindOf(made.mode),
  );
  if (joined || same) {
    return target;
  }
  const knobs = sharedKnobs(target, entry.graph);
  const name = freeName(target.manifest.modes, made.name);
  return TemplateEntrySchema.parse({
    ...target,
    manifest: {
      ...target.manifest,
      modes: {
        ...target.manifest.modes,
        [name]: ownMode(target.manifest, made.mode, {
          knobs,
          bindings: entry.bindings,
          graph: entry.graph,
        }),
      },
    },
    graphs: {
      ...target.graphs,
      [name]: {
        template,
        graph: entry.graph,
        bindings: withKnobs(entry.bindings, knobs),
        graphSha256: entry.graphSha256,
      },
    },
  });
}

/**
 * The mode as its own graph takes the manifest: the list of the knobs the graph has (none when it has every one), and `loras: false`
 * when the graph has no place for the model's LoRA chain.
 */
function ownMode(
  manifest: Manifest,
  mode: ManifestMode,
  own: {
    readonly knobs: Readonly<Record<string, KnobBinding>>;
    readonly bindings: TemplateBindings;
    readonly graph: ComfyGraph;
  },
): ManifestMode {
  const rest = Object.fromEntries(
    Object.entries(mode).filter(([key]) => !['knobs', 'loras', 'boxes'].includes(key)),
  ) as ManifestMode;
  const all = Object.keys(manifest.knobs ?? {});
  return {
    ...rest,
    ...boxesOf(own.graph, own.bindings),
    ...(all.every((one) => one in own.knobs) ? {} : { knobs: Object.keys(own.knobs) }),
    ...(takesLoras(manifest.loras, own.bindings) ? {} : { loras: false as const }),
  };
}

/**
 * The entry with each mode that runs a graph of its own matched again to the entry's manifest, after a refresh read it anew
 * (`withKnobs`, `withLoraBlock` over a stored entry): a knob the entry lost leaves the mode and its bindings, one it gained is not
 * listed for a graph without its node, and a LoRA block the graph has no place for marks the mode `loras: false`, so a request with
 * LoRAs is refused there. `entry` itself when nothing changes; the graphs, hashes and version stay.
 */
export function withOwnModes(entry: TemplateEntry): TemplateEntry {
  if (entry.graphs === undefined) {
    return entry;
  }
  const modes = { ...entry.manifest.modes };
  const graphs = { ...entry.graphs };
  for (const [name, own] of Object.entries(entry.graphs)) {
    const mode = modes[name];
    if (mode !== undefined) {
      const knobs = sharedKnobs(entry, own.graph);
      modes[name] = ownMode(entry.manifest, mode, {
        knobs,
        bindings: own.bindings,
        graph: own.graph,
      });
      graphs[name] = { ...own, bindings: withKnobs(own.bindings, knobs) };
    }
  }
  const same =
    JSON.stringify([entry.manifest.modes, entry.graphs]) === JSON.stringify([modes, graphs]);
  return same ? entry : { ...entry, manifest: { ...entry.manifest, modes }, graphs };
}

/** The bindings with the knobs the target's names give (the template's own are other names for other inputs), or with none. */
function withKnobs(
  bindings: TemplateBindings,
  knobs: Readonly<Record<string, KnobBinding>>,
): TemplateBindings {
  const rest = Object.fromEntries(Object.entries(bindings).filter(([key]) => key !== 'knobs'));
  return (Object.keys(knobs).length === 0 ? rest : { ...rest, knobs }) as TemplateBindings;
}
