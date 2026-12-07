import { AssetIdSchema, AssetSchema, FrameIdSchema, resolvePathArg } from '@onart/contracts';

import { parseImageSpec } from './run-input.ts';
import { askChange } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { StudioContext } from './studio-call.ts';
import type { ImageRef, Project } from '@onart/contracts';

/** An input image: an id the studio knows, or a file the studio imports first. */
export type ImageSource = { readonly id: ImageRef } | { readonly file: string };

/**
 * One `--ref` / `--init` / `--mask` / `--image` value: a frame or asset id as it is, else a file path made absolute for the studio.
 * @throws {RangeError} for an empty value.
 */
export const imageSource = (input: string, io: CliEnvironment): ImageSource => {
  if (input.trim() === '') {
    throw new RangeError('An image option needs a file or a frame or asset id');
  }
  const frame = FrameIdSchema.safeParse(input);
  if (frame.success) {
    return { id: frame.data };
  }
  const asset = AssetIdSchema.safeParse(input);
  return asset.success
    ? { id: asset.data }
    : { file: resolvePathArg(input, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME }).win };
};

/**
 * The pictures of the `--image name=…` options, by name, in the order given.
 * @throws {RangeError} for a malformed spec.
 */
export const namedSources = (
  specs: readonly string[] | undefined,
  io: CliEnvironment,
): Record<string, ImageSource[]> => {
  const named: Record<string, ImageSource[]> = {};
  for (const spec of specs ?? []) {
    const { name, input } = parseImageSpec(spec);
    (named[name] ??= []).push(imageSource(input, io));
  }
  return named;
};

/** An id as it is, a file imported as an asset of the project (once per content). */
export async function resolveImage(
  ctx: StudioContext,
  project: Pick<Project, 'id'>,
  source: ImageSource,
): Promise<ImageRef> {
  if ('id' in source) {
    return source.id;
  }
  const asset = await askChange(ctx, 'assets.import', AssetSchema, (client, options) =>
    client.assets.import({ projectId: project.id, path: source.file }, options),
  );
  return asset.id;
}

/** Every named input's pictures resolved, a file imported as an asset (once per content). */
export const resolveNamed = async (
  ctx: StudioContext,
  project: Project,
  named: Readonly<Record<string, readonly ImageSource[]>>,
): Promise<Record<string, ImageRef[]>> =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(named).map(
        async ([name, sources]) =>
          [
            name,
            await Promise.all(sources.map((source) => resolveImage(ctx, project, source))),
          ] as const,
      ),
    ),
  );

/** The picture of an option that may be absent, resolved. */
export const optionalImage = (
  ctx: StudioContext,
  project: Project,
  source: ImageSource | undefined,
): Promise<ImageRef | undefined> =>
  source === undefined ? Promise.resolve(undefined) : resolveImage(ctx, project, source);
