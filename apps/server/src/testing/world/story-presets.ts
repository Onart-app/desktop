/**
 * The presets of a frame's story: the gallery tile's hover card says when a frame was made, by which model and what was done to it
 * since (a cut-out, a detail pass, an upscale, a restorer), so a live check or a shot needs frames of every such history with no GPU.
 * `story/frames` makes them in the sandbox's thread `story` through the calls the SPA makes (the stub engine draws, its procedures
 * run on the stub's parts); `story/version-work` leaves an upscale running on one card's tile.
 */
import { encodePng } from '@onart/infra/testing';

import { countOf } from './query-count.ts';
import { sandboxOf, STUB, submitTurn, turnEnded } from './scene-kit.ts';

import type { Frame, FrameId, PostProcessRequest, Project } from '@onart/contracts';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';

/** The thread the story's frames are made in. */
const THREAD = 'story';

/** The prompts of the story's frames: a short one, a long one that fills the card's three lines and more. */
const SHORT_PROMPT =
  'A red scarf on a wooden chair by the window, winter morning light, soft shadows, film photo';
const LONG_PROMPT =
  'A quiet harbour town at dawn, seen from the hill above the old lighthouse: wet slate roofs, a thin mist over the water, ' +
  'fishing boats with faded red and blue hulls tied along the stone pier, gulls over the masts, a woman in a yellow raincoat ' +
  'walking a black dog on the promenade, warm light in two or three windows, the sky turning from deep blue to pale peach, ' +
  'shot on medium format film, soft grain, natural colours, no text, no watermark';

const KEEPER =
  'Portrait of an old lighthouse keeper in a knitted sweater, grey beard, storm light from the window, oil painting';

/** The seed of the portrait nothing is done to. */
const PLAIN_SEED = 5522;

/** The size an uploaded picture of the story has, and the long side its upscale ends at. */
const UPLOAD = { width: 3000, height: 2000, upscaled: 6000 } as const;

/** What a turn of the story needs besides its prompt. */
interface Start {
  readonly aspect: string;
  readonly prompt: string;
  readonly seed: number;
  /** The thread's slug, which the frame's file name starts with; the story's own by default. */
  readonly thread?: string;
}

/** A stub frame of the user's own in the story's thread (the world's client is an agent: the author is set). */
const generated = async (
  world: World,
  project: Project,
  { aspect, prompt, seed, thread: slug = THREAD }: Start,
): Promise<Frame> => {
  const thread = await world.client.threads.ensure({ projectId: project.id, slug });
  const [id] = await submitTurn(world, {
    projectId: project.id,
    threadId: thread.id,
    model: STUB,
    mode: 'pattern',
    profile: 'standard',
    aspect,
    prompt,
    seeds: [seed],
    author: 'user',
  });
  if (id === undefined) {
    throw new Error('the story’s frame was not made');
  }
  return world.client.frames.get({ id });
};

/** A procedure run on `frame`, waited for; answers the version it made. */
const procedure = async (
  world: World,
  frame: Frame,
  request: Omit<PostProcessRequest, 'frameId' | 'author'>,
): Promise<Frame> => {
  const { turnId } = await world.client.postprocess.run({
    ...request,
    frameId: frame.id,
    author: 'user',
  });
  await turnEnded(world, turnId);
  const [made] = (await world.client.frames.list({ turnId })).items;
  if (made === undefined) {
    throw new Error(`the ${request.kind} of ${frame.id} made no frame`);
  }
  return made;
};

/** A detail pass of `frame` (the stub's image-to-image at its detail profile), a version of its card. */
const detail = async (world: World, project: Project, frame: Frame): Promise<Frame> => {
  const [id] = await submitTurn(world, {
    projectId: project.id,
    threadId: frame.threadId,
    model: STUB,
    mode: 'tint',
    profile: 'detail',
    prompt: frame.origin === 'generated' ? frame.prompt : 'detail',
    init: frame.id,
    seeds: [frame.origin === 'generated' ? frame.seed : 1],
    asVersion: true,
    author: 'user',
  });
  if (id === undefined) {
    throw new Error('the detail pass made no frame');
  }
  return world.client.frames.get({ id });
};

/** A picture of the user's own, imported: a smooth gradient of the upload's size (`salt` keeps two uploads apart). */
const imported = async (world: World, project: Project, salt: number): Promise<Frame> => {
  const { width, height } = UPLOAD;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      rgba.set([(x * 255) / width, (y * 255) / height, (salt * 90) % 255, 255], at);
    }
  }
  const thread = await world.client.threads.ensure({ projectId: project.id, slug: THREAD });
  const { items } = await world.client.frames.import({
    projectId: project.id,
    threadId: thread.id,
    files: [
      new File([new Uint8Array(encodePng(width, height, rgba))], 'IMG_2041.png', {
        type: 'image/png',
      }),
    ],
    author: 'user',
  });
  const item = items[0];
  if (item?.kind === undefined || item.kind === 'refused') {
    throw new Error('the story’s upload was refused');
  }
  return item.frame;
};

/** The frames of the story by the state they stand for. */
interface Story {
  readonly made: FrameId;
  readonly cutout: FrameId;
  readonly detail: FrameId;
  readonly upscale: FrameId;
  readonly chain: FrameId;
  readonly chainLong: FrameId;
  readonly imported: FrameId;
  readonly importedUp: FrameId;
  readonly long: FrameId;
  /** A portrait nothing was done to: a card on which a version can be made. */
  readonly plain: FrameId;
}

/** Makes every history the hover card tells; answers the frame each state shows, and the portrait a version can be made of. */
const makeStory = async (world: World): Promise<Story> => {
  const project = await sandboxOf(world.client);
  // the procedures refuse to run on a model that is not in memory: a person's own act is a load, so the story makes it first
  await world.client.memory.load({
    targets: [{ postprocess: 'upscale-2048' }, { postprocess: 'cutout' }],
    to: 'vram',
  });
  const made = await generated(world, project, { aspect: '1:1', prompt: SHORT_PROMPT, seed: 201 });
  const scarf = await generated(world, project, { aspect: '1:1', prompt: SHORT_PROMPT, seed: 202 });
  const cutout = await procedure(world, scarf, { kind: 'cutout' });
  const teapot = await generated(world, project, { aspect: '1:1', prompt: SHORT_PROMPT, seed: 90 });
  const detailed = await detail(world, project, teapot);
  const portrait = await generated(world, project, { aspect: '2:3', prompt: KEEPER, seed: 5521 });
  const upscaled = await procedure(world, portrait, { kind: 'upscale-2048' });
  // a portrait nothing was done to: `story/version-work` makes a version on its card
  const plain = await generated(world, project, {
    aspect: '2:3',
    prompt: KEEPER,
    seed: PLAIN_SEED,
  });
  const crane = await generated(world, project, {
    aspect: '1:1',
    prompt:
      'A white paper crane on a dark slate table, a single rainbow beam of light through a prism across it, studio photo',
    seed: 1207,
  });
  const craneCut = await procedure(world, crane, { kind: 'cutout' });
  const chain = await procedure(world, craneCut, { kind: 'upscale', upscale: { longSide: 4096 } });
  const four = await generated(world, project, { aspect: '1:1', prompt: SHORT_PROMPT, seed: 1208 });
  const fourDetail = await detail(world, project, four);
  const fourClean = await procedure(world, fourDetail, { kind: 'restore' });
  const fourCut = await procedure(world, fourClean, { kind: 'cutout' });
  const chainLong = await procedure(world, fourCut, { kind: 'upscale-2048' });
  const upload = await imported(world, project, 1);
  const uploadBase = await imported(world, project, 2);
  const importedUp = await procedure(world, uploadBase, {
    kind: 'upscale',
    upscale: { longSide: UPLOAD.upscaled },
  });
  // a thread named as the prompt's topic gives the frame a file name too long for one line of the card
  const long = await generated(world, project, {
    aspect: '2:3',
    prompt: LONG_PROMPT,
    seed: 88412,
    thread: 'harbour-town-at-dawn-seen-from-the-hill',
  });
  return {
    made: made.id,
    cutout: cutout.id,
    detail: detailed.id,
    upscale: upscaled.id,
    chain: chain.id,
    chainLong: chainLong.id,
    imported: upload.id,
    importedUp: importedUp.id,
    long: long.id,
    plain: plain.id,
  };
};

/** How slow the stub's steps are while `story/version-work` holds an upscale running (`?ms=`), and the most it takes. */
const WORK_STEP_MS = 4000;
const WORK_STEP_MAX_MS = 60_000;

/** The story's presets (spread into `PRESETS`). */
export const STORY_PRESETS: Readonly<Record<string, Preset>> = {
  'story/frames': {
    about:
      'the frames of every history the tile’s hover card tells, in the sandbox project’s thread `story`: made, a cut-out, a detail pass, a 2048 upscale, a cut-out then a 4096 upscale, a detail, restorer, cut-out and 2048 chain, an upload, an upload upscaled to 6000, a long prompt; answers the frame of each',
    run: makeStory,
  },
  'story/version-work': {
    about:
      'a 2048 upscale of the story’s plain portrait (run `story/frames` first) running at `?ms=` a step (default 4000) so its tile shows work; `stub/slow?ms=0` lets it run out',
    needs: async (world) => {
      const project = await sandboxOf(world.client);
      const { items } = await world.client.frames.list({ projectId: project.id });
      return items.some((frame) => frame.mode === 'upscale-2048')
        ? undefined
        : 'run `story/frames` first';
    },
    run: async (world, query) => {
      const project = await sandboxOf(world.client);
      const { items } = await world.client.frames.list({ projectId: project.id });
      const portrait = items.find(
        (frame) => frame.origin === 'generated' && frame.seed === PLAIN_SEED,
      );
      if (portrait === undefined) {
        throw new Error('the story has no plain portrait');
      }
      world.switches.stubStepMs = countOf(query, 'ms', WORK_STEP_MS, { max: WORK_STEP_MAX_MS });
      const result = await world.client.postprocess.run({
        kind: 'upscale-2048',
        frameId: portrait.id,
        force: true,
        author: 'user',
      });
      return { frame: portrait.id, turnId: result.turnId };
    },
  },
};
