import { FrameSizeInputSchema, FrameSizeSchema, ImageRefSchema } from '@onart/contracts';

import { invalidInput, invalidSchema } from './failure.ts';
import { compact, findProject, modesFor, projectSlugOf } from './run-command.ts';
import { inferMode, parseAspect } from './run-input.ts';
import { ask, succeed } from './studio-call.ts';

import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Aspect, ImageRef } from '@onart/contracts';

/** The options of `onart size` as commander hands them over; see `register-run.ts` for their help. */
export interface SizeFlags {
  readonly model: string;
  readonly mode?: string | undefined;
  readonly profile?: string | undefined;
  readonly size?: number | undefined;
  readonly aspect?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly ref?: readonly string[] | undefined;
  readonly init?: string | undefined;
  /** The mask of `--init`: it sets no size, it only picks the mode a run with it would take (the area edit). */
  readonly mask?: string | undefined;
  readonly project?: string | undefined;
}

/** `--ref` / `--init` values as image ids; a file path is not one (the size needs a project's image, not an import). */
const imageIds = (values: readonly string[]): ImageRef[] =>
  values.map((value) => {
    const id = ImageRefSchema.safeParse(value);
    if (!id.success) {
      throw new RangeError(`"${value}" is not an image id: onart size takes a frm_… or ast_… id`);
    }
    return id.data;
  });

/** What the options say before the studio is asked: the images as ids, the aspect and the project slug (required only with images). */
function readFlags(flags: SizeFlags): {
  refs: ImageRef[];
  init?: ImageRef;
  mask?: ImageRef;
  aspect?: Aspect;
  slug?: string;
} {
  const init = flags.init === undefined ? undefined : imageIds([flags.init])[0];
  const mask = flags.mask === undefined ? undefined : imageIds([flags.mask])[0];
  const aspect = parseAspect(flags);
  const refs = imageIds(flags.ref ?? []);
  return {
    refs,
    ...(init === undefined ? {} : { init }),
    ...(mask === undefined ? {} : { mask }),
    ...(aspect === undefined ? {} : { aspect }),
    ...(refs.length > 0 || init !== undefined ? { slug: projectSlugOf(flags.project) } : {}),
  };
}

/**
 * `onart size`: `generate.size`, the size a `onart run` of the same shape options would be generated at, with
 * nothing queued (the mode is `--mode`, else the one `onart run` infers from the images). `--ref` / `--init` ids are judged for `--project`, which they require (no project is the default); nothing is imported.
 */
export async function sizeCommand(ctx: StudioContext, flags: SizeFlags): Promise<CliOutcome> {
  let read;
  try {
    read = readFlags(flags);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  const { refs, init, mask, aspect, slug } = read;
  const projectId = slug === undefined ? undefined : (await findProject(ctx, slug)).id;
  const input = FrameSizeInputSchema.safeParse(
    compact({
      model: flags.model,
      mode:
        flags.mode ??
        inferMode({
          hasInit: init !== undefined,
          hasMask: mask !== undefined,
          refCount: refs.length,
          modes: await modesFor(ctx, flags.model),
        }),
      profile: flags.profile,
      size: flags.size,
      aspect,
      projectId,
      refs: refs.length === 0 ? undefined : refs,
      init,
    }),
  );
  if (!input.success) {
    return invalidSchema('Invalid size request', input.error.issues);
  }
  const size = await ask(ctx, 'generate.size', FrameSizeSchema, (client, options) =>
    client.generate.size(input.data, options),
  );
  const warned = size.warnings.length > 0 ? ` (${String(size.warnings.length)} warning(s))` : '';
  return succeed(
    size,
    `${String(size.width)}×${String(size.height)} in mode ${size.mode}${warned}`,
  );
}
