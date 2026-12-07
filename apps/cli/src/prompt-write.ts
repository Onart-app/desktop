import {
  AssetIdSchema,
  FrameSchema,
  PromptCorrectInputSchema,
  PromptCorrectionSchema,
  PromptDescriptionSchema,
  PromptDetailInputSchema,
  PromptDetailSchema,
  PromptPictureRoleSchema,
} from '@onart/contracts';

import { invalidInput, isFailure, parseFrameId, parseInput } from './failure.ts';
import { imageSource, resolveImage } from './run-images.ts';
import { findProject, projectSlugOf } from './run-command.ts';
import { ask, askHelper, succeed } from './studio-call.ts';
import { readText } from './text-input.ts';

import type { CliEnvironment } from './environment.ts';
import type { ImageSource } from './run-images.ts';
import type { CliOutcome, HelperBound, StudioContext } from './studio-call.ts';
import type { TextReaders } from './text-input.ts';
import type {
  ImageRef,
  PromptDetail,
  PromptDetailInput,
  PromptPicture,
  PromptPictureRole,
} from '@onart/contracts';

/** What `onart prompt write` takes. */
export interface PromptWriteFlags {
  /** The model the prompt is for (an id from `onart models`). */
  readonly model?: string | undefined;
  /** The brief from a file, or `-` for stdin (non-Latin text). */
  readonly file?: string | undefined;
  /** The request's pictures the helper sees, `<role>=<file or id>`, in order (a bare value is a reference). */
  readonly image?: readonly string[] | undefined;
  /** The project the call is for: its workspace's texts write the prompt, and a picture given as a file is imported into it. */
  readonly project?: string | undefined;
  /** The area painted on the `base` picture: a mask file (red = the area) or an `ast_…` id; the helper sees the base with its contour in red. */
  readonly area?: string | undefined;
}

/**
 * One `--image` value: `<base|start|input|reference|style>=<file or frm_ / ast_ id>`; a value without a role is a reference. The role
 * is the part before the first `=` only when it names one, so a path with an `=` stays whole.
 * @throws {RangeError} for an empty value.
 */
const pictureSpec = (
  spec: string,
  io: CliEnvironment,
): { role: PromptPictureRole; source: ImageSource } => {
  const equals = spec.indexOf('=');
  const role = PromptPictureRoleSchema.safeParse(equals === -1 ? '' : spec.slice(0, equals).trim());
  return role.success
    ? { role: role.data, source: imageSource(spec.slice(equals + 1).trim(), io) }
    : { role: 'reference', source: imageSource(spec, io) };
};

/**
 * The mask of `--area`: a file or an `ast_…` id, for the first `base` picture (the area belongs to the base).
 * @throws {RangeError} for an area with no base picture, or an id that is no asset (a mask is an uploaded file).
 */
function areaSource(
  flags: PromptWriteFlags,
  specs: readonly { role: PromptPictureRole }[],
  io: CliEnvironment,
): ImageSource | undefined {
  if (flags.area === undefined) {
    return undefined;
  }
  if (!specs.some(({ role }) => role === 'base')) {
    throw new RangeError('--area is the area painted on the base: give --image base=<picture> too');
  }
  const source = imageSource(flags.area, io);
  if ('id' in source && !AssetIdSchema.safeParse(source.id).success) {
    throw new RangeError('--area is a mask file or an ast_… id, never a frame');
  }
  return source;
}

/**
 * The pictures of `--image` (the first base carrying the `--area` mask), a file imported as an asset of the project; the project's id, when
 * one was needed (`--project`, or a file to import).
 */
async function picturesOf(
  ctx: StudioContext,
  flags: PromptWriteFlags,
  io: CliEnvironment,
): Promise<{ pictures: PromptPicture[]; projectId?: string }> {
  const specs = (flags.image ?? []).map((spec) => pictureSpec(spec, io));
  const area = areaSource(flags, specs, io);
  const sources = [...specs.map(({ source }) => source), ...(area === undefined ? [] : [area])];
  const project =
    flags.project === undefined && sources.every((source) => 'id' in source)
      ? undefined
      : await findProject(ctx, projectSlugOf(flags.project));
  const resolve = (source: ImageSource): Promise<ImageRef> => {
    if ('id' in source) {
      return Promise.resolve(source.id);
    }
    // a file is imported into the project, which `project` always is when one is given
    return project === undefined
      ? Promise.reject(new RangeError('a file needs --project'))
      : resolveImage(ctx, project, source);
  };
  const mask = area === undefined ? undefined : AssetIdSchema.parse(await resolve(area));
  const firstBase = specs.findIndex(({ role }) => role === 'base');
  const pictures = await Promise.all(
    specs.map(async ({ role, source }, at) => ({
      role,
      image: await resolve(source),
      ...(mask !== undefined && at === firstBase ? { area: mask } : {}),
    })),
  );
  return project === undefined ? { pictures } : { pictures, projectId: project.id };
}

/**
 * `onart prompt write <brief> [--model m] [--file path] [--image role=img]… [--project slug]` (`prompt.correct`): the studio's prompt
 * helper writes a prompt from a brief, for that model; nothing is stored or applied. With `--image` the helper sees those pictures (a
 * base, a start picture, references, a style picture: the settings' switch of «Новий промт» permitting) and `pictures` says how many
 * it saw (`blind` when it cannot see). Answers `{ positive, note?, pictures?, blind? }`.
 */
export async function promptWriteCommand(
  ctx: StudioContext,
  input: {
    readonly brief: string | undefined;
    readonly readers: TextReaders;
    readonly io: CliEnvironment;
  },
  flags: PromptWriteFlags,
): Promise<CliOutcome> {
  let brief: string | undefined;
  try {
    brief = await readText({ name: 'text', inline: input.brief, file: flags.file }, input.readers);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  const fields = {
    positive: '',
    instruction: brief,
    ...(flags.model !== undefined && { model: flags.model }),
  };
  // the brief is judged before a picture is imported
  const checked = parseInput(PromptCorrectInputSchema, fields, 'Invalid prompt brief');
  if (isFailure(checked)) {
    return checked;
  }
  let seen: Awaited<ReturnType<typeof picturesOf>>;
  try {
    seen = await picturesOf(ctx, flags, input.io);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  const request = parseInput(
    PromptCorrectInputSchema,
    {
      ...fields,
      ...(seen.pictures.length > 0 && { pictures: seen.pictures }),
      ...(seen.projectId !== undefined && { projectId: seen.projectId }),
    },
    'Invalid prompt brief',
  );
  if (isFailure(request)) {
    return request;
  }
  const written = await askHelper(ctx, {
    procedure: 'prompt.correct',
    schema: PromptCorrectionSchema,
    call: (client, options) => client.prompt.correct(request, options),
  });
  return succeed(written, 'prompt written; nothing was stored');
}

/**
 * `onart prompt describe <frm_…>` (`prompt.describe`): the helper's vision model reads the frame's picture and writes the prompt that
 * would make it; the frame is not touched. Answers `{ positive, note? }`.
 */
export async function promptDescribeCommand(ctx: StudioContext, id: string): Promise<CliOutcome> {
  const frameId = parseFrameId(id);
  if (isFailure(frameId)) {
    return frameId;
  }
  const described = await askHelper(ctx, {
    procedure: 'prompt.describe',
    schema: PromptDescriptionSchema,
    call: (client, options) => client.prompt.describe({ frameId }, options),
  });
  return succeed(described, 'prompt read from the picture; nothing was stored');
}

/**
 * The helper writes a prompt for each detail area of a mask (`prompt.detail`), from that area's crop alone; the studio reads the areas as
 * a submit does, so each entry names its area by its own bounds. Shared by `onart prompt detail` and `onart run --refine`.
 * `bound` is how long the call may take when it is more than the helper calls' own (a run's wait).
 * @throws {CliAbort} with the studio's failure (`LLM_UNAVAILABLE`, `LLM_NO_VISION`, `INVALID_INPUT` for a mask with no detail area…).
 */
export const writeDetailPrompts = (
  ctx: StudioContext,
  input: PromptDetailInput,
  bound?: HelperBound,
): Promise<PromptDetail> =>
  askHelper(ctx, {
    procedure: 'prompt.detail',
    schema: PromptDetailSchema,
    call: (client, options) => client.prompt.detail(input, options),
    bound,
  });

/** What `onart prompt detail` takes. */
export interface PromptDetailFlags {
  /** The mask whose green areas are the detail areas: a file or an `ast_…` id. */
  readonly mask?: string | undefined;
  /** The short brief for the areas, inline or from a file (`-` is stdin). */
  readonly brief?: string | undefined;
  readonly briefFile?: string | undefined;
}

/**
 * `onart prompt detail <frm_…> --mask <image> [--brief <text>]` (`prompt.detail`): the helper's vision model describes each detail area
 * of the mask from that area's crop and answers `{ areas: [{ bounds, positive }], note? }`; nothing is stored. Send the entries back as
 * the request's `detail.areas` (`onart run --refine` does it by itself).
 */
export async function promptDetailCommand(
  ctx: StudioContext,
  id: string,
  flags: PromptDetailFlags,
  io: CliEnvironment,
): Promise<CliOutcome> {
  const frameId = parseFrameId(id);
  if (isFailure(frameId)) {
    return frameId;
  }
  if (flags.mask === undefined) {
    return invalidInput('--mask <image> is required: the detail areas are its green areas');
  }
  let instruction: string | undefined;
  let source: ImageSource;
  try {
    const readers = { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME, readStdin: io.readStdin };
    instruction = await readText(
      { name: 'brief', inline: flags.brief, file: flags.briefFile },
      readers,
    );
    source = imageSource(flags.mask, io);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
    client.frames.get({ id: frameId }, options),
  );
  const mask = await resolveImage(ctx, { id: frame.projectId }, source);
  const input = parseInput(
    PromptDetailInputSchema,
    {
      frameId,
      mask,
      projectId: frame.projectId,
      ...(instruction === undefined || instruction === '' ? {} : { instruction }),
    },
    'Invalid detail request',
  );
  if (isFailure(input)) {
    return input;
  }
  const written = await writeDetailPrompts(ctx, input);
  return succeed(written, 'detail prompts written from each area; nothing was stored');
}
