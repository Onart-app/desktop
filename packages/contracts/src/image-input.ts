import { z } from 'zod';

import type { ModelModeInfo, ModelModeInputs } from './model-info.ts';
import type { ResolvedJob } from './resolved-job.ts';
import type { ImageRef } from './request.ts';

// Named image inputs: a mode declares a picture field of its own (`control`, `style`, …) beside `refs`, `init` and
// `mask`, and a request fills it by name. Nothing here names a model: the manifest says what a mode takes, the request what it holds.

/** The three inputs that have a field of their own on a request: a mode's named input never takes these names. */
const FIXED_INPUTS: readonly string[] = ['refs', 'init', 'mask'];

/** A named image input: the lowercase name a mode declares (`control`, `style`), never `refs`, `init` or `mask`. */
export const ImageInputNameSchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/)
  .refine((name) => !FIXED_INPUTS.includes(name), {
    message: 'refs, init and mask have fields of their own',
  });
/** A named image input. */
export type ImageInputName = z.infer<typeof ImageInputNameSchema>;

/** One named input of a mode: how many pictures it takes (`min` 0 = optional) and the name the panel draws, when it is not the words table's. */
export const ManifestImageInputSchema = z
  .strictObject({
    label: z.string().min(1).optional(),
    min: z.int().nonnegative(),
    max: z.int().positive(),
  })
  .refine((input) => input.min <= input.max, { message: 'Expected images.min <= images.max' });
/** One named input of a mode. */
export type ManifestImageInput = z.infer<typeof ManifestImageInputSchema>;

/** A mode's named inputs by name. */
export const ManifestImagesSchema = z.record(ImageInputNameSchema, ManifestImageInputSchema);
/** A mode's named inputs by name. */
export type ManifestImages = z.infer<typeof ManifestImagesSchema>;

/** The pictures a request names, by name (`GenerationRequest.images`). */
export type RequestImages = Readonly<Record<string, readonly ImageRef[]>>;

/** The fields of a request that hold pictures: the one place their layout is read. */
export interface ImageFields {
  readonly refs?: readonly ImageRef[] | undefined;
  readonly init?: ImageRef | undefined;
  readonly mask?: ImageRef | undefined;
  readonly images?: RequestImages | undefined;
}

/** Where a picture sits in a request. */
export type ImageWhere =
  | { readonly field: 'refs'; readonly index: number }
  | { readonly field: 'init' }
  | { readonly field: 'mask' }
  | { readonly field: 'images'; readonly name: string; readonly index: number };

/** One picture of a request and where it sits. */
export interface PlacedImage {
  readonly where: ImageWhere;
  readonly ref: ImageRef;
}

/**
 * Every picture a request names, in one order: the refs, the init image, the mask, then each named input in the request's own order.
 * The one list core's resolution and its project-following read, so no door drops a field; {@link imagesInOrder} puts values back.
 */
export function imageRefsOf(request: ImageFields): PlacedImage[] {
  const placed: PlacedImage[] = (request.refs ?? []).map((ref, index) => ({
    where: { field: 'refs', index },
    ref,
  }));
  if (request.init !== undefined) {
    placed.push({ where: { field: 'init' }, ref: request.init });
  }
  if (request.mask !== undefined) {
    placed.push({ where: { field: 'mask' }, ref: request.mask });
  }
  for (const [name, refs] of Object.entries(request.images ?? {})) {
    refs.forEach((ref, index) => placed.push({ where: { field: 'images', name, index }, ref }));
  }
  return placed;
}

/** The pictures of a request's fields, each field holding what `values` (one per {@link imageRefsOf} entry, in its order) gave it. */
export interface ImagesInOrder<T> {
  readonly refs: T[];
  readonly init?: T;
  readonly mask?: T;
  /** Absent when the request names no input. */
  readonly images?: Record<string, T[]>;
}

/** Lays `values` (one per picture of `request`, in {@link imageRefsOf}'s order) back into the request's fields. */
export function imagesInOrder<T>(request: ImageFields, values: readonly T[]): ImagesInOrder<T> {
  const placed = imageRefsOf(request);
  const refs: T[] = [];
  const images: Record<string, T[]> = {};
  let init: T | undefined;
  let mask: T | undefined;
  placed.forEach(({ where }, at) => {
    const value = values[at] as T;
    if (where.field === 'refs') {
      refs.push(value);
    } else if (where.field === 'init') {
      init = value;
    } else if (where.field === 'mask') {
      mask = value;
    } else {
      (images[where.name] ??= []).push(value);
    }
  });
  return {
    refs,
    ...(init === undefined ? {} : { init }),
    ...(mask === undefined ? {} : { mask }),
    ...(Object.keys(images).length === 0 ? {} : { images }),
  };
}

/** The request with every picture replaced by `refs` (one per {@link imageRefsOf} entry): a field the request lacks stays absent. */
export function withImageRefs<T extends ImageFields>(request: T, refs: readonly ImageRef[]): T {
  const laid = imagesInOrder(request, refs);
  return {
    ...request,
    ...(request.refs === undefined ? {} : { refs: laid.refs }),
    ...(laid.init === undefined ? {} : { init: laid.init }),
    ...(laid.mask === undefined ? {} : { mask: laid.mask }),
    ...(request.images === undefined ? {} : { images: laid.images ?? {} }),
  };
}

/**
 * The modes that can take the named pictures a draft holds (`names`): each name is an input the mode declares, and each input the mode
 * requires (`min` 1 or more) is among the names. The one test `pickMode` and `inferMode` narrow by before they pick as they always did.
 */
export const modesHolding = (
  modes: readonly ModelModeInfo[],
  names: readonly string[],
): ModelModeInfo[] =>
  modes.filter(({ inputs }) => {
    const declared = inputs.images ?? [];
    return (
      names.every((name) => declared.some((input) => input.name === name)) &&
      declared.every((input) => input.min === 0 || names.includes(input.name))
    );
  });

/** The mode a draft that holds named pictures (and no init image or reference) goes to: the first of {@link modesHolding} that declares one of `names`. */
export const namedModeOf = (
  modes: readonly ModelModeInfo[],
  names: readonly string[],
): ModelModeInfo | undefined =>
  names.length === 0
    ? undefined
    : modesHolding(modes, names).find(({ inputs }) =>
        (inputs.images ?? []).some((input) => names.includes(input.name)),
      );

/** One named input of a model. */
type ModelImageInput = NonNullable<ModelModeInputs['images']>[number];

/**
 * The named inputs the model takes in some mode, each once, in the order the modes list them: the zone the panel draws for a name while
 * any mode takes it. Its `max` is the largest any mode takes, its `min` and `label` the first mode's.
 */
export const namedInputsOf = (modes: readonly ModelModeInfo[]): ModelImageInput[] => {
  const byName = new Map<string, ModelImageInput>();
  for (const input of modes.flatMap((mode) => mode.inputs.images ?? [])) {
    const seen = byName.get(input.name);
    byName.set(
      input.name,
      seen === undefined ? input : { ...seen, max: Math.max(seen.max, input.max) },
    );
  }
  return [...byName.values()];
};

/** The content hashes of a job's named pictures, by name; `undefined` when it holds none (the frame key and the sidecar then carry no `images`). */
export const imageHashes = (
  images: ResolvedJob['images'],
): Record<string, string[]> | undefined => {
  const named = Object.entries(images ?? {}).filter(([, list]) => list.length > 0);
  return named.length === 0
    ? undefined
    : Object.fromEntries(named.map(([name, list]) => [name, list.map(({ sha256 }) => sha256)]));
};
