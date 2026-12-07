/**
 * The gallery scene: three projects (the sandbox, `harbour` and `kiosk`, whose name has the longest length the studio
 * takes, 64 characters) with several threads of real frames from the stub engine (instant, no GPU), in four aspects and
 * two sizes, one turn by an agent, a liked frame, a disliked one, favourites in two projects, a comment and trashed frames of two projects. The state the feed,
 * the grid, the lightbox, the frame menus and the move between projects are looked at in.
 */
import { join } from 'node:path';

import { SANDBOX_SLUG } from '@onart/core';

import { STUB, submitTurn } from './scene-kit.ts';

import type { FrameId, GenerationRequest, Project, ProjectId } from '@onart/contracts';
import type { World } from './world.ts';

/** The second project's slug; the first is the studio's own sandbox. */
const HARBOUR_SLUG = 'harbour';

/** The third project: a name of exactly `PROJECT_NAME_MAX` (64) characters, to see how lists and menus carry it. */
const KIOSK_SLUG = 'kiosk';
const KIOSK_NAME = 'Seaside kiosk posters, a very long project name for the lists 64';

/** One turn to generate: where, what and how big. */
interface TurnPlan {
  readonly thread: string;
  readonly prompt: string;
  readonly aspect: string;
  readonly profile: 'sketch' | 'standard';
  readonly seeds: readonly number[];
  readonly author?: GenerationRequest['author'];
}

const SANDBOX_TURNS: readonly TurnPlan[] = [
  {
    thread: 'lighthouse',
    prompt: 'a lighthouse on a cliff at dusk, painterly, soft haze over the water',
    aspect: '4:5',
    profile: 'sketch',
    seeds: [101, 102, 103, 104],
  },
  {
    thread: 'lighthouse',
    prompt: 'the same lighthouse in a storm, square crop, dramatic light',
    aspect: '1:1',
    profile: 'standard',
    seeds: [111, 112, 113],
  },
  {
    thread: 'portraits',
    prompt: 'portrait of an old fisherman, weathered face, 85mm, overcast light',
    aspect: '16:9',
    profile: 'sketch',
    seeds: [121, 122, 123, 124],
  },
  {
    thread: 'portraits',
    prompt: 'a quick colour study from the agent, three variations on the fisherman',
    aspect: '4:5',
    profile: 'sketch',
    seeds: [131, 132, 133],
    author: 'agent:tester',
  },
];

const HARBOUR_TURNS: readonly TurnPlan[] = [
  {
    thread: 'boats',
    prompt: 'fishing boats in a morning harbour, flat colours, bold shapes',
    aspect: '4:5',
    profile: 'sketch',
    seeds: [201, 202, 203],
  },
  {
    thread: 'market',
    prompt: 'a fish market stall under a striped awning, warm tones',
    aspect: '3:2',
    profile: 'standard',
    seeds: [211, 212],
  },
];

/** Two turns of one seed: the project the gallery opens on shows two cards, and a request of several seeds is one card. */
const KIOSK_TURNS: readonly TurnPlan[] = [301, 302].map((seed) => ({
  thread: 'posters',
  prompt: 'a poster for a seaside kiosk, big letters, bright stripes',
  aspect: '3:4',
  profile: 'sketch',
  seeds: [seed],
}));

/** Submits one turn on the stub engine and waits for its frames; answers their ids, oldest first. */
const generate = async (world: World, projectId: ProjectId, plan: TurnPlan): Promise<FrameId[]> => {
  const thread = await world.client.threads.ensure({ projectId, slug: plan.thread });
  return submitTurn(world, {
    projectId,
    threadId: thread.id,
    model: STUB,
    mode: 'pattern',
    profile: plan.profile,
    aspect: plan.aspect,
    prompt: plan.prompt,
    seeds: [...plan.seeds],
    author: plan.author ?? 'user', // the world's client is an agent; the scene's pictures are the user's own
  });
};

/** A project of the scene by its slug, made once. */
const project = async (world: World, slug: string, name: string): Promise<Project> => {
  const existing = (await world.client.projects.list()).find((one) => one.slug === slug);
  return (
    existing ??
    world.client.projects.add({
      slug,
      name,
      outputRoot: join(world.dataDir, 'projects', slug),
      defaultModel: STUB,
    })
  );
};

/** Generates the turns of every project of the scene: the frames of each turn, in the order of the plans. */
const generateAll = async (world: World): Promise<FrameId[][]> => {
  const sandbox = (await world.client.projects.list()).find((one) => one.slug === SANDBOX_SLUG);
  if (sandbox === undefined) {
    throw new Error('the studio has no sandbox project');
  }
  const harbour = await project(world, HARBOUR_SLUG, 'Harbour');
  const kiosk = await project(world, KIOSK_SLUG, KIOSK_NAME);
  const frames: FrameId[][] = [];
  for (const [owner, plans] of [
    [sandbox, SANDBOX_TURNS],
    [harbour, HARBOUR_TURNS],
    [kiosk, KIOSK_TURNS],
  ] as const) {
    for (const plan of plans) {
      frames.push(await generate(world, owner.id, plan));
    }
  }
  return frames;
};

/** «Обране»: a favourite in the sandbox (apart from its like) and two in `harbour`, so the view spans projects. */
const favour = (
  world: World,
  sandbox: readonly FrameId[],
  harbour: readonly FrameId[] | undefined,
) =>
  world.client.frames.favorite({
    ids: [...sandbox, ...(harbour?.slice(0, 2) ?? [])],
    favorite: true,
  });

/** Puts the world in the gallery scene. */
export const galleryScene = async (world: World): Promise<void> => {
  const [lighthouse, storm, fisherman, , boats] = await generateAll(world);
  const first = lighthouse?.[0];
  const next = lighthouse?.[1];
  const last = storm?.at(-1);
  const sunk = boats?.at(-1);
  if (
    first === undefined ||
    next === undefined ||
    last === undefined ||
    sunk === undefined ||
    fisherman === undefined
  ) {
    throw new Error('the gallery scene generated fewer frames than planned');
  }
  await world.client.frames.vote({ ids: [first, ...fisherman.slice(0, 1)], vote: 'like' });
  // one frame the default view hides, so «Дизлайкнуті» has something to show
  const disliked = storm?.[0];
  if (disliked === undefined) {
    throw new Error('the gallery scene has no frame to dislike');
  }
  await world.client.frames.vote({ ids: [disliked], vote: 'dislike' });
  await favour(world, [first], boats);
  await world.client.frames.comment({
    id: next,
    comment: 'the sky is right, the water is too flat',
  });
  // the trash holds frames of two projects, so the restore dialog has a «where from» to ask about
  await world.client.frames.trash({ ids: [last, sunk], author: 'user' });
};
