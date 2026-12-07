import { buildTemplateGraph, loaderName } from '../build-job.ts';
import { defaultJob, offeredManifest } from './jobs.ts';

import type { ComfyGraph, Manifest, ResolvedJob } from '@onart/contracts';
import type { TemplateEntry } from '@onart/contracts';

type Value = string | number | boolean | readonly [string, number];
type Slot = { node: string; input: string } | undefined;

/** Every `node.input → value` of a graph. */
function flat(graph: ComfyGraph): Map<string, Value> {
  const out = new Map<string, Value>();
  for (const [id, node] of Object.entries(graph)) {
    for (const [name, value] of Object.entries(node.inputs)) {
      out.set(`${id}.${name}`, value);
    }
  }
  return out;
}

const at = (slot: Slot): string[] => (slot === undefined ? [] : [`${slot.node}.${slot.input}`]);

/** Input names that carry a job parameter wherever they sit: one of them left unbound is a binding the importer missed. */
const PARAMETERS = [
  'width',
  'height',
  'seed',
  'noise_seed',
  'steps',
  'cfg',
  'sampler_name',
  'scheduler',
];

/** The last variant of each role: a file unlike the default. */
function lastVariants(manifest: Manifest): NonNullable<ResolvedJob['files']> {
  const sources = Object.entries(manifest.sources ?? {});
  return Object.fromEntries(
    sources.map(([role, source]) => {
      const last = source.variants.at(-1) ?? { id: source.default, sha256: '' };
      return [role, { variant: last.id, sha256: last.sha256 }];
    }),
  );
}

/** The first listed value that is not the default, if any. */
const otherThan = (list: readonly string[] | undefined, fallback: string | undefined) =>
  (list ?? []).find((name) => name !== fallback);

/** The job whose values are all distinct and unlike any value of a template: prompt, negative, seed, steps, cfg, size, sampler, scheduler, last variant of each role. */
function sentinelJob(manifest: Manifest): ResolvedJob {
  const { advanced } = offeredManifest(manifest);
  return {
    ...defaultJob(manifest),
    promptResolved: 'SENTINEL-PROMPT',
    negative: 'SENTINEL-NEGATIVE',
    seed: 987_654_321,
    steps: 37,
    cfg: 6.25,
    width: 1360,
    height: 912,
    ...otherField('sampler', advanced?.sampler, manifest.defaults.sampler),
    ...otherField('scheduler', advanced?.scheduler, manifest.defaults.scheduler),
    files: lastVariants(manifest),
  };
}

/** `{ [key]: first listed value that is not the default }`, or nothing when the manifest offers no other. */
function otherField<K extends string>(
  key: K,
  list: readonly string[] | undefined,
  fallback: string | undefined,
): Partial<Record<K, string>> {
  const other = otherThan(list, fallback);
  return other === undefined ? {} : ({ [key]: other } as Record<K, string>);
}

/** Each sentinel value and the inputs the bindings say it must land in. */
function expectedPlaces(entry: TemplateEntry, job: ResolvedJob): [string | number, string[]][] {
  const { manifest, bindings } = entry;
  const named = (value: string | undefined, slot: Slot): [string, string[]][] =>
    value === undefined || slot === undefined ? [] : [[value, at(slot)]];
  return [
    ['SENTINEL-PROMPT', at(bindings.positive)],
    ['SENTINEL-NEGATIVE', manifest.features.negative === false ? [] : at(bindings.negative)],
    [987_654_321, at(bindings.seed)],
    [37, at(bindings.steps)],
    [6.25, at(bindings.cfg)],
    [1360, bindings.size.map((one) => `${one.node}.${one.width}`)],
    [912, bindings.size.map((one) => `${one.node}.${one.height}`)],
    ...named(job.sampler !== manifest.defaults.sampler ? job.sampler : undefined, bindings.sampler),
    ...named(
      job.scheduler !== manifest.defaults.scheduler ? job.scheduler : undefined,
      bindings.scheduler,
    ),
    ...Object.entries(bindings.files).map(([role, slot]): [string, string[]] => [
      loaderName(manifest, role, job.files),
      at(slot),
    ]),
  ];
}

/** The sentinel values that went to other inputs than the bindings name. */
function misplaced(after: Map<string, Value>, expected: [string | number, string[]][]): string[] {
  return expected.flatMap(([value, places]) => {
    const found = [...after]
      .filter(([, one]) => one === value)
      .map(([key]) => key)
      .sort();
    const wanted = [...places].sort();
    return found.join() === wanted.join()
      ? []
      : [`${String(value)} went to [${found.join(', ')}], expected [${wanted.join(', ')}]`];
  });
}

/** Inputs no binding names that are a job parameter by name, or changed between the default job and the sentinel job. */
function strays(
  after: Map<string, Value>,
  before: Map<string, Value>,
  bound: Set<string>,
): string[] {
  return [...after].flatMap(([key, value]) => {
    if (bound.has(key)) {
      return [];
    }
    if (PARAMETERS.includes(key.slice(key.indexOf('.') + 1))) {
      return [`${key} is a job parameter but is not bound`];
    }
    return JSON.stringify(before.get(key)) === JSON.stringify(value)
      ? []
      : [`${key} changed but is not bound`];
  });
}

/**
 * The sentinel test: a job with a distinct value for the prompt, negative, seed, steps, cfg, sampler,
 * scheduler, width, height and each role's file must put each value in exactly the input the bindings name and nowhere else, and
 * leave every other input of the graph as it was; an input named like a job parameter (`width`, `seed`, `steps`, …) that no binding
 * names is a binding missed. Returns one line per violation (empty = the bindings are right). It catches a binding through
 * `ConditioningZeroOut`, a widget shift and a missed `ModelSampling*` size.
 */
export function sentinelViolations(entry: TemplateEntry): string[] {
  const job = sentinelJob(entry.manifest);
  const after = flat(buildTemplateGraph(entry, job));
  const before = flat(buildTemplateGraph(entry, defaultJob(entry.manifest)));
  const expected = expectedPlaces(entry, job);
  // the recipes write the size's side into an encoder's `resolution` (the anchors name it)
  const refs = entry.bindings.recipe?.refs;
  const bound = new Set([
    ...expected.flatMap(([, places]) => places),
    `${entry.bindings.output}.filename_prefix`,
    ...(refs?.resolution === undefined ? [] : [`${refs.node}.${refs.resolution.input}`]),
  ]);
  return [...misplaced(after, expected), ...strays(after, before, bound)];
}
