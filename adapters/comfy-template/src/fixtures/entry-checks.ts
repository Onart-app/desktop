import { modeInputs, modeParts, resolveModelFiles } from '@onart/contracts';
import { latentSize } from '@onart/contracts/testing';

import { buildTemplateGraph, loaderName } from '../build-job.ts';
import { defaultJob, offeredManifest } from './jobs.ts';

import type {
  ComfyGraph,
  ResolvedImage,
  ResolvedJob,
  TemplateBindings,
  TemplateSlot,
} from '@onart/contracts';
import type { TemplateEntry } from '@onart/contracts';

/** `[role, variant id]` of every variant of every role of an entry; with `skipDefault`, without each role's default. */
export function variantPicks(entry: TemplateEntry, skipDefault: boolean): [string, string][] {
  return Object.entries(entry.manifest.sources ?? {}).flatMap(([role, source]) =>
    source.variants
      .filter((variant) => !skipDefault || variant.id !== source.default)
      .map((variant): [string, string] => [role, variant.id]),
  );
}

/** The default job with one role's variant swapped in. */
export function swapJob(entry: TemplateEntry, [role, variant]: [string, string]): ResolvedJob {
  const files = resolveModelFiles(entry.manifest, { [role]: variant });
  return defaultJob(entry.manifest, files === undefined ? {} : { files });
}

/** The slot of a role's file; a role with none is a bug of the entry. */
function fileSlot(entry: TemplateEntry, role: string): TemplateSlot {
  const slot = entry.bindings.files[role];
  if (slot === undefined) {
    throw new Error(`the entry has no file slot for ${role}`);
  }
  return slot;
}

/** `Class.input` of a slot. */
const classInput = (entry: TemplateEntry, slot: TemplateSlot): string =>
  `${entry.graph[slot.node]?.class_type ?? ''}.${slot.input}`;

/** The loader inputs (`Class.input`) and every file name the manifest offers for them: the capture saw no model files. */
export function manifestChoices(entry: TemplateEntry): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [role, variant] of variantPicks(entry, false)) {
    const key = classInput(entry, fileSlot(entry, role));
    const files = { [role]: { variant, sha256: '0'.repeat(64) } };
    out[key] = [...(out[key] ?? []), loaderName(entry.manifest, role, files)];
  }
  return out;
}

/** A value that must be there. */
function must<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('expected a value');
  }
  return value;
}

/** The default job with each sampler, then each scheduler the manifest offers: `checkGraph` refuses one the node does not list. */
export function offeredNameJobs(entry: TemplateEntry): ResolvedJob[] {
  const base = defaultJob(entry.manifest);
  const names = (key: 'sampler' | 'scheduler'): string[] =>
    offeredManifest(entry.manifest).advanced?.[key] ?? [];
  return [
    ...names('sampler').map((sampler): ResolvedJob => ({ ...base, sampler })),
    ...names('scheduler').map((scheduler): ResolvedJob => ({ ...base, scheduler })),
  ];
}

/** A picture as core would hand it over: `index` keeps the hashes and paths apart. */
const picture = (index: number, size: { width: number; height: number }): ResolvedImage => ({
  ref: `ast_00000000${String(index)}0`,
  sha256: String(index).repeat(64),
  path: String.raw`E:\check\picture-${String(index)}.png`,
  ...size,
});

/**
 * One job per shape of every mode of an entry: the references and the named pictures at the least and at the most the mode takes, the
 * start picture and the mask when it takes them, and a base off the grid and one past the limits for a mask.
 */
export function modeJobs(entry: TemplateEntry): ResolvedJob[] {
  const base = defaultJob(entry.manifest);
  const size = { width: base.width, height: base.height };
  return Object.entries(entry.manifest.modes).flatMap(([mode, spec]) => {
    const { refs, init, mask, images } = modeInputs(spec);
    const counts = [...new Set([refs.min, refs.max])];
    const named = (end: 'min' | 'max'): Record<string, ResolvedImage[]> =>
      Object.fromEntries(
        Object.entries(images).map(([name, range], at) => [
          name,
          Array.from({ length: range[end] }, (_, number) => picture(20 + at * 4 + number, size)),
        ]),
      );
    const made = (count: number, extra: Partial<ResolvedJob> = {}): ResolvedJob => ({
      ...base,
      mode,
      refs: Array.from({ length: count }, (_, at) => picture(at + 1, size)),
      ...(Object.keys(images).length === 0
        ? {}
        : { images: named(count === refs.min ? 'min' : 'max') }),
      ...(init ? { init: picture(11, size) } : {}),
      ...(mask ? { mask: picture(12, size) } : {}),
      ...extra,
    });
    const box = { ...size, left: 12, top: 8 };
    const inBox = { width: size.width - 24, height: size.height - 16 };
    return [
      ...counts.map((count) => made(count)),
      ...(counts.length === 1 && Object.keys(images).length > 0
        ? [made(refs.min, { images: named('max') })]
        : []),
      ...(mask
        ? [
            made(refs.min, {
              init: picture(11, inBox),
              mask: picture(12, inBox),
              draw: box,
            }),
            made(refs.min, {
              init: picture(11, { width: 3000, height: 2000 }),
              mask: picture(12, { width: 3000, height: 2000 }),
              draw: { ...box, scaled: true },
            }),
          ]
        : []),
    ];
  });
}

/**
 * The size a built payload will render, which `checkAdapter` compares: the first size target's width and height, or for a mode that
 * starts on a picture (the target is cut out) the size the engine draws from it.
 */
export function outputSizeOf(
  entry: TemplateEntry,
  payload: Record<string, unknown>,
  job: ResolvedJob,
): { width: number; height: number } | undefined {
  const { bindings, recipes } = modeParts(entry, job.mode);
  if (!recipes) {
    return ownGraphSize(bindings, payload as ComfyGraph);
  }
  const target = must(bindings.size[0]);
  const node = payload[target.node] as { inputs: Record<string, number> } | undefined;
  if (node === undefined) {
    return latentSize(payload as ComfyGraph, job, must(bindings.recipe));
  }
  return { width: must(node.inputs[target.width]), height: must(node.inputs[target.height]) };
}

/** The width and height an input pair of a node holds, when both are numbers. */
function sizeAt(
  node: { inputs: Record<string, unknown> } | undefined,
  inputs: { width: string; height: string },
): { width: number; height: number } | undefined {
  const width = node?.inputs[inputs.width];
  const height = node?.inputs[inputs.height];
  return typeof width === 'number' && typeof height === 'number' ? { width, height } : undefined;
}

/**
 * The size a template's own graph renders: its size node's literals, else the scale laid on the picture the latent is made of.
 * `undefined` when the graph sizes the frame from a picture with nothing to read (the check then skips the size).
 */
function ownGraphSize(
  bindings: TemplateBindings,
  graph: ComfyGraph,
): { width: number; height: number } | undefined {
  const target = bindings.size[0];
  const literal = target === undefined ? undefined : sizeAt(graph[target.node], target);
  const fit = bindings.pictures?.fit;
  const link = fit === undefined ? undefined : graph[fit.node]?.inputs[fit.input];
  return (
    literal ??
    sizeAt(Array.isArray(link) ? graph[String(link[0])] : undefined, {
      width: 'width',
      height: 'height',
    })
  );
}

/** The `node.input` keys whose values differ between two graphs. */
function changedInputs(before: ComfyGraph, after: ComfyGraph): string[] {
  const flat = (graph: ComfyGraph): [string, string][] =>
    Object.entries(graph).flatMap(([id, node]) =>
      Object.entries(node.inputs).map(([name, value]): [string, string] => [
        `${id}.${name}`,
        JSON.stringify(value),
      ]),
    );
  const was = new Map(flat(before));
  return flat(after)
    .filter(([key, value]) => was.get(key) !== value)
    .map(([key]) => key);
}

/** What changes in the default graph when one variant is swapped in, against what should change: the role's loader input only. */
export function swapEffects(
  entry: TemplateEntry,
  pick: [string, string],
): { changed: string[]; wanted: string[] } {
  const slot = fileSlot(entry, pick[0]);
  const base = buildTemplateGraph(entry, defaultJob(entry.manifest));
  const changed = changedInputs(base, buildTemplateGraph(entry, swapJob(entry, pick)));
  return { changed, wanted: [`${slot.node}.${slot.input}`] };
}
