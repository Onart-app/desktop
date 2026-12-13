import {
  areaRouteOf,
  AssetSchema,
  AuthorSchema,
  DETAIL_STRENGTH,
  DetailRequestSchema,
  detailAreasModeOf,
  carriedBy,
  detailAreasRequest,
  FrameIdSchema,
  FrameSchema,
  framePictures,
  isGeneratedFrame,
  leaveGone,
  NO_PICTURES,
  refinePlanOf,
  refineProfileOf,
  refineRequestOf,
  requestOfTurn,
  SubmitResultSchema,
  wholeFrameMask,
} from '@onart/contracts';

import { ASSISTANT_GAPS, routesOfProject } from './area-route.ts';
import { CliAbort, invalidInput } from './failure.ts';
import { studioModels } from './models-command.ts';
import { writeDetailPrompts } from './prompt-write.ts';
import { imageSource, resolveImage } from './run-images.ts';
import { ThreadFeedSchema } from './run-from.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { submitNote, withNotes } from './submit-note.ts';
import { readText } from './text-input.ts';
import { helperBound, waitForTurn, waitSettings } from './wait.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { RunFlags } from './run-flags.ts';
import type { ImageSource } from './run-images.ts';
import type { CliOutcome, HelperBound, StudioContext } from './studio-call.ts';
import type {
  AssetId,
  Author,
  Carried,
  FramePictures,
  GeneratedFrame,
  GenerationRequest,
} from '@onart/contracts';

/**
 * The options `--refine` reads. Every other option of `run` describes a request of its own, or places the frame (its project, thread
 * and seed): a refine is a new version of its frame, in the frame's own project and thread, on the frame's own request, so they have
 * no say in it and are refused rather than ignored.
 */
const READ_BY_REFINE: ReadonlySet<string> = new Set<keyof RunFlags>([
  'refine',
  'mask',
  'detailStrength',
  'detailPrompt',
  'detailPromptFile',
  'detailBrief',
  'detailBriefFile',
  'author',
  'force',
  'ifNotLoaded',
  'wait',
  'waitTimeout',
]);

/** The option of `run` a flags key stands for: `detailPromptFile` is `--detail-prompt-file`. */
const optionOf = (key: string): string =>
  `--${key.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

/** The first option given that `--refine` does not read, as the failure that refuses it before any call; undefined when none is. */
function strayOption(flags: RunFlags): CliFailure | undefined {
  const stray = Object.entries(flags).find(
    ([key, value]) => value !== undefined && !READ_BY_REFINE.has(key),
  );
  return stray === undefined
    ? undefined
    : invalidInput(
        `--refine makes a new version of the frame in its own project and thread, on its own request and seed: it takes no ${optionOf(stray[0])}`,
        { flag: optionOf(stray[0]) },
      );
}

/**
 * The detail areas of `--refine`: `--mask` the mask (its green areas are redrawn at full size) and `--detail-strength` how far;
 * the strength alone has nothing to act on, and one out of its range is refused before any call.
 */
async function detailAreasFlags(
  flags: RunFlags,
  io: CliEnvironment,
): Promise<DetailAreas | { error: CliFailure }> {
  const strength = DetailRequestSchema.safeParse({ strength: flags.detailStrength });
  if (!strength.success) {
    return {
      error: invalidInput(
        `--detail-strength is a number from ${String(DETAIL_STRENGTH.min)} to ${String(DETAIL_STRENGTH.max)}`,
        { flag: 'detail-strength' },
      ),
    };
  }
  try {
    const readers = { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME, readStdin: io.readStdin };
    const prompt = await readText(
      { name: 'detail-prompt', inline: flags.detailPrompt, file: flags.detailPromptFile },
      readers,
    );
    const brief = await readText(
      { name: 'detail-brief', inline: flags.detailBrief, file: flags.detailBriefFile },
      readers,
    );
    const given = [
      [flags.detailStrength, '--detail-strength'],
      [prompt, '--detail-prompt'],
      [brief, '--detail-brief'],
    ] as const;
    if (flags.mask === undefined) {
      const stray = given.find(([value]) => value !== undefined);
      return stray === undefined
        ? { mask: undefined, strength: undefined, prompt: undefined, brief: undefined }
        : { error: invalidInput(`${stray[1]} with --refine needs --mask <image>`) };
    }
    if (prompt !== undefined && brief !== undefined) {
      return {
        error: invalidInput(
          '--detail-prompt is sent as it is and calls no assistant, so --detail-brief has nothing to steer: give one',
        ),
      };
    }
    if (prompt === '' || brief === '') {
      return {
        error: invalidInput('--detail-prompt and --detail-brief take a text, not an empty one'),
      };
    }
    return { mask: imageSource(flags.mask, io), strength: strength.data.strength, prompt, brief };
  } catch (error) {
    if (error instanceof RangeError) {
      return { error: invalidInput(error.message) };
    }
    throw error;
  }
}

/**
 * The detail areas `--mask` and its options ask for; no mask is a plain refine. `prompt` is the one text every area is redrawn from
 * (no assistant is asked), `brief` the short brief the assistant writes the areas' own prompts by.
 */
interface DetailAreas {
  readonly mask: ImageSource | undefined;
  readonly strength: number | undefined;
  readonly prompt: string | undefined;
  readonly brief: string | undefined;
}

/**
 * `request` with its detail areas' texts: the one `--detail-prompt` as `detail.prompt`, else what the assistant wrote from each area's
 * crop (`prompt.detail`) as `detail.areas`, matched by the areas' own bounds. The assistant is asked when `--detail-brief` is given or
 * the profile's detail switch is on (`areaRouteOf`); with it off the areas go with the detail kind's ready text. With no assistant, or
 * one that cannot see, the request goes as it is and `warnings` says why. A plain refine has no areas and no call. The call is
 * bounded by `bound`, the run's own wait: a cold assistant loads its model before it writes the first area.
 * @throws {CliAbort} for any other failure of the assistant's call.
 */
async function withAreaPrompts(
  ctx: StudioContext,
  { frame, request }: { frame: GeneratedFrame; request: GenerationRequest },
  areas: DetailAreas,
  bound: HelperBound,
): Promise<{ request: GenerationRequest; warnings: string[] }> {
  if (areas.mask === undefined || request.mask === undefined) {
    return { request, warnings: [] };
  }
  if (areas.prompt !== undefined) {
    return {
      request: { ...request, detail: { ...request.detail, prompt: areas.prompt } },
      warnings: [],
    };
  }
  const routes =
    areas.brief === undefined ? await routesOfProject(ctx, frame.projectId) : undefined;
  if (areaRouteOf(routes, 'detail', { prompt: '', idea: areas.brief ?? '' }) !== 'assistant') {
    return { request, warnings: [] };
  }
  try {
    const written = await writeDetailPrompts(
      ctx,
      {
        frameId: frame.id,
        mask: request.mask,
        projectId: frame.projectId,
        ...(areas.brief === undefined ? {} : { instruction: areas.brief }),
      },
      bound,
    );
    const entries = written.areas
      .filter((area) => area.positive.trim() !== '')
      .map((area) => ({ bounds: area.bounds, prompt: area.positive.trim() }));
    return {
      request:
        entries.length === 0
          ? request
          : { ...request, detail: { ...request.detail, areas: entries } },
      warnings: [],
    };
  } catch (error) {
    if (error instanceof CliAbort && ASSISTANT_GAPS.has(error.failure.error.code)) {
      return {
        request,
        warnings: [
          `the detail areas were not given prompts of their own (${error.failure.error.code}: ${error.failure.error.message}); each is redrawn from the frame's prompt`,
        ],
      };
    }
    throw error;
  }
}

/**
 * The mask that covers the whole of `frame` (`wholeFrameMask`) uploaded as an asset of the frame's project, for a refine that runs in
 * a mask mode. The studio makes it per request; the same bytes are one asset, and it is no picture of the person's.
 */
async function uploadWholeMask(ctx: StudioContext, frame: GeneratedFrame): Promise<AssetId> {
  const file = new File([wholeFrameMask(frame.width, frame.height)], 'mask.png', {
    type: 'image/png',
  });
  const asset = await askChange(ctx, 'assets.upload', AssetSchema, (client, options) =>
    client.assets.upload({ projectId: frame.projectId, file }, options),
  );
  return asset.id;
}

/** Whether a frame of the gallery is out of reach as a reference: its record is gone, or it lies in the trash or was purged. */
async function frameGone(ctx: StudioContext, id: string): Promise<boolean> {
  const found = FrameIdSchema.safeParse(id);
  if (!found.success) {
    return false;
  }
  try {
    const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
      client.frames.get({ id: found.data }, options),
    );
    return frame.status !== 'active';
  } catch (error) {
    if (error instanceof CliAbort && error.failure.error.code === 'NOT_FOUND') {
      return true;
    }
    throw error;
  }
}

/**
 * The pictures a refine of `frame` carries: its own references and named pictures from the request its turn stored (cut to the
 * count the frame used), less the ones that are gone, and how many were. A frame made with none reads nothing more of its thread.
 */
async function picturesOf(
  ctx: StudioContext,
  frame: GeneratedFrame,
): Promise<{ pictures: FramePictures; gone: number }> {
  if (frame.refs.length === 0 && frame.images === undefined) {
    return { pictures: NO_PICTURES, gone: 0 };
  }
  const feed = await ask(ctx, 'threads.get', ThreadFeedSchema, (client, options) =>
    client.threads.get({ id: frame.threadId }, options),
  );
  const pictures = framePictures(frame, requestOfTurn(feed.turns, frame));
  const ids = [...pictures.refs, ...Object.values(pictures.images).flat()];
  const checked = await Promise.all(
    ids.map(async (id) => ((await frameGone(ctx, id)) ? [id] : [])),
  );
  return leaveGone(pictures, new Set(checked.flat()));
}

/** The line of the answer that tells what the refine left out of the frame's pictures; none when it left nothing out. */
function leftOutLine(carried: Carried, gone: number): string[] {
  const kept = carried.refs !== undefined || carried.images !== undefined;
  return [
    ...(carried.left === 0
      ? []
      : [
          kept
            ? `the model takes fewer pictures than the frame was made with: ${String(carried.left)} left out of the refine`
            : `the model takes no references: the ${String(carried.left)} picture(s) the frame was made with are not used`,
        ]),
    ...(gone === 0
      ? []
      : [`${String(gone)} reference(s) of the frame are gone (trash or purged) and left out`]),
  ];
}

/**
 * The request of a refine of `frame`: the window's «Деталізувати» (`refineRequest`), or with `--mask` the detail areas of the
 * mask (`detailAreasRequest`, in the mode the model's start image takes), both carrying the frame's own references and named
 * pictures as far as the mode takes them (`notes` says what was left out). A model that takes no start image is refused with its reason.
 */
async function requestOf(
  ctx: StudioContext,
  frame: GeneratedFrame,
  areas: DetailAreas,
): Promise<{ request: GenerationRequest; notes: string[] } | { error: CliFailure }> {
  const model = (await studioModels(ctx)).find((one) => one.id === frame.model);
  const { pictures, gone } = await picturesOf(ctx, frame);
  if (areas.mask === undefined) {
    const plan = refinePlanOf(model, pictures);
    if (plan === null) {
      return {
        error: invalidInput(
          `${frame.model} cannot refine a frame: it has no image-to-image mode or no detail profile`,
          { model: frame.model },
        ),
      };
    }
    const mask = plan.whole === undefined ? undefined : await uploadWholeMask(ctx, frame);
    return {
      request: refineRequestOf(frame, plan, refineProfileOf(model), mask),
      notes: leftOutLine(plan.carried, gone),
    };
  }
  const mode = detailAreasModeOf(model, false, pictures);
  if (mode === null) {
    return {
      error: invalidInput(
        `${frame.model} takes no start image: it cannot redraw areas of a frame`,
        {
          model: frame.model,
        },
      ),
    };
  }
  const mask = await resolveImage(ctx, { id: frame.projectId }, areas.mask);
  const carried = carriedBy(model, mode, pictures);
  return {
    request: detailAreasRequest(frame, mode, {
      mask,
      ...(areas.strength === undefined ? {} : { strength: areas.strength }),
      carried,
    }),
    notes: leftOutLine(carried, gone),
  };
}

/** The request with who asks it and the options that say how the studio treats it (`--force`, `--if-not-loaded`). */
const askedBy = (
  request: GenerationRequest,
  author: Author,
  flags: RunFlags,
): GenerationRequest => ({
  ...request,
  author,
  ...(flags.force === true && { force: true }),
  ...(flags.ifNotLoaded !== undefined && { ifNotLoaded: flags.ifNotLoaded }),
});

/**
 * `onart run --refine <frm_…>` (`generate.submit`): the request «Деталізувати» makes in the window, one logic with it
 * (`refineRequest`): the frame's own prompt, negative, seed, style and LoRAs, image to image from the frame at the model's detail
 * profile, as a new version of the frame, in its project and thread; with `--mask` it redraws the mask's green areas at full
 * size instead, each area from its own prompt the assistant writes from the area's crop (`--detail-brief` steers it; `--detail-prompt`
 * sends one text for all and asks no assistant; none that sees: the run goes without and warns). The area prompts may take as long as
 * `--wait-timeout` (a cold assistant loads first); past it the run ends exit 3 with nothing queued. `--wait` follows it to its
 * frames. It refuses every option it does not read (`--prompt`, `--model`, `--project`, `--seed`…) before any call.
 */
export async function refineCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  flags: RunFlags,
): Promise<CliOutcome> {
  const stray = strayOption(flags);
  if (stray !== undefined) {
    return stray;
  }
  const id = FrameIdSchema.safeParse(flags.refine);
  if (!id.success) {
    return invalidInput(`--refine "${flags.refine ?? ''}" is not a frame id (frm_...)`);
  }
  const author = AuthorSchema.safeParse(flags.author ?? ctx.author);
  if (!author.success) {
    return invalidInput(`"${flags.author ?? ''}" is not an author: use user or agent:<name>`);
  }
  const areas = await detailAreasFlags(flags, io);
  if ('error' in areas) {
    return areas.error;
  }
  const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
    client.frames.get({ id: id.data }, options),
  );
  if (!isGeneratedFrame(frame)) {
    return invalidInput(
      `${frame.id} is an imported picture: it has no prompt or model to refine with`,
    );
  }
  const built = await requestOf(ctx, frame, areas);
  if ('error' in built) {
    return built.error;
  }
  const prompted = await withAreaPrompts(
    ctx,
    { frame, request: built.request },
    areas,
    helperBound(flags.waitTimeout, io),
  );
  const request = askedBy(prompted.request, author.data, flags);
  const where = { projectId: frame.projectId, threadId: frame.threadId };
  const result = withNotes(
    await askChange(ctx, 'generate.submit', SubmitResultSchema, (client, options) =>
      client.generate.submit(request, options),
    ),
    [...built.notes, ...prompted.warnings],
  );
  return flags.wait === true
    ? waitForTurn(ctx, result, waitSettings(flags.waitTimeout, io), where)
    : succeed({ ...where, ...result }, submitNote(result));
}
