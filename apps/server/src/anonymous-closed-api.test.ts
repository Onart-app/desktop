/**
 * The anonymous session is closed to agents through every door over a studio on port 0 with its own data
 * dir, the stub engine and a fake llama-server. A live session holds a frame, a running job with a turn behind it and a helper
 * call waiting, beside a normal project that has work of its own. An agent client (`cli`, then `mcp`) walks every procedure
 * the agents may call (one table, checked against the contract: a new procedure fails here until it is placed) and the event
 * stream, live and replayed, and finds nothing of the session: no id, name, prompt or count. Every call that names the
 * session's workspace, project, thread, turn, job, frame or helper call, or a path in its folder, is answered exactly as the same
 * call naming what never existed, the deletes and the queue clear among them (the agents carry the user's word, as `--yes` sends it; without it such a call answers `CONFIRM_NEEDED`
 * alike for the session's ids and any other). The user is `web`.
 * The studio and the scene are built once for the file; each test walks one part, in order.
 */
import { join } from 'node:path';

import {
  AGENT_PLUMBING_PROCEDURES,
  ANONYMOUS_PROJECT_NAME,
  ANONYMOUS_PROJECT_SLUG,
  ANONYMOUS_WORKSPACE_NAME,
  CLIENT_HEADER,
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  EFFECT_PROCEDURES,
  USER_ONLY_PROCEDURES,
  needsWord,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';
import { ANONYMOUS_FOLDER } from '@onart/core';
import { makeSampleImage } from '@onart/infra/testing';
import { beforeAll, describe, expect, it } from 'vitest';

import { collect, DOORS, LEAD_DOORS, submission, unknownTwin } from './testing/agent-doors.ts';
import { STATELESS_PROCEDURES } from './testing/agent-doors-stateless.ts';
import { loadLlm } from './testing/llm-load.ts';
import { startLlm, useLlmWorld } from './testing/llm-world.ts';
import { waitFor } from '@onart/contracts/testing';
import { outcomeOf, refusalOf } from './testing/refusal.ts';
import { generateIn, SESSION_MARKER } from './testing/session-jobs.ts';
import { clientFor, engineSetup, eventsOf, onSide } from './testing/studio-world.ts';

import type { Session } from './testing/agent-doors.ts';
import type { LlmHarness } from './testing/llm-world.ts';
import type { Client } from './testing/studio-world.ts';
import type { TurnId } from '@onart/contracts';

useLlmWorld('file');

type Callable = (input?: unknown) => Promise<unknown>;

/** The procedure `name` (dotted) of a client. */
const procedure = (client: Client, name: string): Callable =>
  name
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], client) as Callable;

/** `value`, or a failure naming `what` (a step of the scene that found nothing). */
const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) {
    throw new Error(`the scene found no ${what}`);
  }
  return value;
};

/** The one hold of the stub: while `on`, a running job waits after each sampler step until `release`. */
const makeHold = () => {
  const hold = { on: false, release: undefined as (() => void) | undefined };
  const afterStep = (): Promise<void> =>
    hold.on
      ? new Promise<void>((resolve) => {
          hold.release = resolve;
        })
      : Promise.resolve();
  return { hold, engines: engineSetup({ afterStep }) };
};

/** The live session and the normal project beside it, as the walk needs them. */
interface Scene {
  readonly seen: Session;
  readonly needles: readonly string[];
  readonly heldTurnId: TurnId;
  readonly normalTurnId: TurnId;
  /** The session's helper call, waiting for the lane. */
  readonly helper: Promise<unknown>;
}

/**
 * A normal project with a frame and a queued job, and the session: a frame, a running job with a turn behind it (held in the
 * engine) and a helper call waiting for the lane. The user is `h.client`.
 */
const setUpScene = async (h: LlmHarness, hold: { on: boolean }): Promise<Scene> => {
  const lead = h.client;
  const real = await lead.projects.add({
    slug: 'real',
    outputRoot: join(h.dataDir, 'projects', 'real'),
  });
  const realFrame = await generateIn(lead, { projectId: real.id }, 'a normal fox');
  const realThread = await lead.threads.ensure({ projectId: real.id, slug: 'main' });
  const session = await lead.anonymous.start();
  const first = await generateIn(lead, session, `a coin, ${SESSION_MARKER}`);
  const thread = await lead.threads.ensure({ projectId: session.projectId, slug: 'main' });
  hold.on = true;
  const held = SubmitResultSchema.parse(
    await lead.generate.submit({ ...submission(session.projectId, thread.id), seeds: [2, 3] }),
  );
  const inSession = onSide(lead, 'session');
  await waitFor(
    async () => (await inSession.queue.status()).running !== null,
    'the session job to run',
  );
  const normal = SubmitResultSchema.parse(
    await lead.generate.submit({
      ...submission(real.id, realThread.id),
      prompt: 'a normal fox',
      seeds: [5],
    }),
  );
  const helper = lead.prompt.correct({
    positive: `a fox, ${SESSION_MARKER}`,
    projectId: session.projectId,
  });
  await waitFor(
    async () => (await inSession.queue.status()).llm.length === 1,
    'the helper call to wait',
  );
  const seen: Session = {
    ...session,
    threadId: thread.id,
    frameId: found(first?.frameId, 'session frame'),
    turnId: held.turnId,
    jobId: found(held.jobIds[0], 'session job'),
    taskId: found((await inSession.queue.status()).llm[0]?.id, 'helper call'),
    realId: real.id,
    realFrameId: found(realFrame?.frameId, 'normal frame'),
    realWorkspaceId: real.workspaceId,
    folder: join(h.dataDir, ANONYMOUS_FOLDER),
  };
  const needles = [
    seen.workspaceId,
    seen.projectId,
    seen.threadId,
    seen.frameId,
    seen.turnId,
    ...held.jobIds,
    first?.id ?? '',
    first?.turnId ?? '',
    seen.taskId,
    SESSION_MARKER,
    ANONYMOUS_PROJECT_NAME,
    ANONYMOUS_PROJECT_SLUG,
    ANONYMOUS_WORKSPACE_NAME,
  ];
  expect(needles.every((needle) => needle !== '')).toBe(true);
  return { seen, needles, heldTurnId: held.turnId, normalTurnId: normal.turnId, helper };
};

/** What the user sees of the session: a refused call changes none of it. */
const lookAtSession = async (lead: Client, projectId: Session['projectId']) => ({
  projects: (await lead.projects.list()).map(({ id, name, workspaceId }) => ({
    id,
    name,
    workspaceId,
  })),
  workspaces: await lead.workspaces.list(),
  frames: (await lead.frames.list({ projectId })).items.map((frame) => frame.id),
  jobs: (await onSide(lead, 'session').jobs.list({})).map(({ id, state, projectId: project }) => ({
    id,
    state,
    projectId: project,
  })),
});

/** One valid call of `name` that names nothing of the session: its answer, as text. */
const answerOf = async (agent: Client, name: string, input: unknown): Promise<string> =>
  JSON.stringify(
    await procedure(
      agent,
      name,
    )(input).catch((error: unknown) => {
      throw new Error(`${name} failed: ${String(error)}`, { cause: error });
    }),
  );

/** The calls of one door that name the session: each is answered exactly as the same call naming what never existed (details too). */
const expectNamingUnknown = async (agent: Client, name: string, scene: Scene) => {
  const inputs = DOORS[name]?.naming?.(scene.seen) ?? [];
  // together: a call the window never answers (`ui.command`) waits its time out, and the calls of a door do not depend on each other
  await Promise.all(
    inputs.map(async (input) => {
      const twin = unknownTwin(scene.seen, input);
      expect(twin.pairs.length, `${name} names the session`).toBeGreaterThan(0);
      const [named, unknown] = await Promise.all([
        outcomeOf(procedure(agent, name)(input), twin.pairs),
        outcomeOf(procedure(agent, name)(twin.input), twin.pairs),
      ]);
      expect(named, `${name} ${JSON.stringify(input)}`).toBe(unknown);
    }),
  );
};

/** Every door of the table that waits for the lane (`late`) or none of them. */
const walkDoors = async (agent: Client, scene: Scene, late: boolean) => {
  for (const [door, one] of Object.entries(DOORS)) {
    if ((one.late === true) === late) {
      await expectNamingUnknown(agent, door, scene);
    }
  }
};

/** The queue and the lists an agent sees: the normal project's alone, with its own counts. */
const expectNormalOnly = async (agent: Client, scene: Scene) => {
  expect(await agent.queue.status()).toMatchObject({
    running: null,
    queued: 1,
    waitingGpu: 0,
    waitingModel: 0,
    llm: [],
    turns: [{ turnId: scene.normalTurnId, total: 1, done: 0, failed: 0, cancelled: 0 }],
    spell: { total: 1, done: 0, failed: 0, cancelled: 0 },
  });
  expect((await agent.system.status()).queue).toMatchObject({ running: null, queued: 1, llm: [] });
  const frames = (await agent.frames.list({})).items.map((frame) => frame.id);
  expect(frames).toEqual([scene.seen.realFrameId]);
  expect((await agent.workspaces.list()).some((one) => 'kind' in one)).toBe(false);
};

/** The answers of every valid call of the table's doors as `agent`, as text. */
const cleanAnswers = async (agent: Client): Promise<string[]> => {
  const answers: string[] = [];
  for (const [name, door] of Object.entries(DOORS)) {
    for (const input of door.clean ?? []) {
      answers.push(await answerOf(agent, name, input));
    }
  }
  return answers;
};

/** What of the session `values` carry, as text: the needles found in them. */
const sessionIn = (scene: Scene, values: readonly unknown[]): string[] => {
  const text = JSON.stringify(values);
  return scene.needles.filter((needle) => text.includes(needle));
};

/**
 * The table names every procedure an agent may call once (the user-only ones `onart` calls itself included), and only user-only
 * procedures as user doors.
 */
const expectTableWhole = (): void => {
  const plumbing: readonly string[] = AGENT_PLUMBING_PROCEDURES;
  const callable = EFFECT_PROCEDURES.filter(
    (name) => USER_ONLY_PROCEDURES[name] === undefined || plumbing.includes(name),
  );
  expect([...Object.keys(DOORS), ...STATELESS_PROCEDURES].sort()).toEqual([...callable].sort());
  expect(
    Object.keys(LEAD_DOORS).filter((name) => USER_ONLY_PROCEDURES[name] === undefined),
  ).toEqual([]);
};

/** The agent clients the walk is made as. */
const CLIENTS = ['cli', 'mcp'] as const;

/** One agent client's name. */
type AgentName = (typeof CLIENTS)[number];

/** The studio, the scene in it and what the tests below read of it. */
interface World {
  readonly h: LlmHarness;
  readonly hold: ReturnType<typeof makeHold>['hold'];
  readonly agents: Readonly<Record<AgentName, Client>>;
  /** Each agent's stream, open since before the scene was built. */
  readonly live: readonly ReturnType<typeof collect>[];
  readonly scene: Scene;
  /** What the user saw of the session before any agent call. */
  readonly before: Awaited<ReturnType<typeof lookAtSession>>;
}

/** Starts the studio and the helper, opens each agent's stream and builds the scene; the user checks it can see the session. */
const setUpWorld = async (): Promise<World> => {
  const { hold, engines } = makeHold();
  const h = await startLlm({ engines });
  await loadLlm(h);
  const agents = Object.fromEntries(
    CLIENTS.map((name) => [
      name,
      clientFor(h.studio.url, { [CLIENT_HEADER]: name, [CONFIRMED_HEADER]: CONFIRMED_VALUE }),
    ]),
  ) as Record<AgentName, Client>;
  const live = CLIENTS.map((name) => collect(agents[name], `${name} live`));
  const scene = await setUpScene(h, hold);
  // the user sees the session, so the scans below could find it
  const lead = h.client;
  const { seen } = scene;
  expect(JSON.stringify(await lead.frames.list({ projectId: seen.projectId }))).toContain(
    seen.frameId,
  );
  expect(JSON.stringify(h.studio.events.readAfter(0))).toContain(seen.projectId);
  // one queued job on each side
  expect((await lead.queue.status()).queued).toBe(1);
  expect((await onSide(lead, 'session').queue.status()).queued).toBe(1);
  return { h, hold, agents, live, scene, before: await lookAtSession(lead, seen.projectId) };
};

describe('the anonymous session, closed to agents', () => {
  // one studio and one scene, built once; each test does one part of the walk, so a slow PC fails a named part
  let world: World;
  beforeAll(async () => {
    world = await setUpWorld();
  });

  it('the table places every procedure an agent may call', expectTableWhole);

  it.each(CLIENTS)('%s finds nothing of the session in any valid call’s answer', async (name) => {
    expect(sessionIn(world.scene, await cleanAnswers(world.agents[name]))).toEqual([]);
  });

  it.each(CLIENTS)(
    '%s is answered every call that names the session as one that names nothing, and refused every user-only call',
    async (name) => {
      const agent = world.agents[name];
      await walkDoors(agent, world.scene, false);
      for (const [door, input] of Object.entries(LEAD_DOORS)) {
        // the session's own procedures are not there for an agent; the other user-only ones are refused
        expect((await refusalOf(procedure(agent, door)(input(world.scene.seen)))).code, door).toBe(
          door.startsWith('anonymous.') ? 'NOT_FOUND' : 'FORBIDDEN',
        );
      }
    },
  );

  it.each(CLIENTS)('%s sees the normal project alone in the queue and the lists', async (name) => {
    await expectNormalOnly(world.agents[name], world.scene);
  });

  it('the agents’ calls changed nothing of the session', async () => {
    expect(await lookAtSession(world.h.client, world.scene.seen.projectId)).toEqual(world.before);
  });

  it('the agents’ event streams, live and replayed, carry nothing of the session', async () => {
    const { h, scene } = world;
    // the log replayed to a client that opens it now; a normal project's event, which an agent sees, marks the end of what
    // each stream has to deliver
    const replays = CLIENTS.map((name) => collect(world.agents[name], `${name} replayed`));
    await h.client.projects.pin({ id: scene.seen.realId, pinned: true });
    const last = eventsOf(h.studio, 'project.updated').at(-1)?.id ?? 0;
    const streams = [...world.live, ...replays];
    await Promise.all(streams.map((one) => one.through(last)));
    const events = (await Promise.all(streams.map((one) => one.stop()))).flat();
    expect(events.length).toBeGreaterThan(0);
    expect(sessionIn(scene, events)).toEqual([]);
  });

  it('a call that needs the user’s word answers CONFIRM_NEEDED without it, the session’s ids and unknown ones alike', async () => {
    const bare = clientFor(world.h.studio.url, { [CLIENT_HEADER]: 'cli' });
    const unknown = { id: 'prj_zzzzzzzzzz', purge: true };
    let asked = 0;
    for (const [name, door] of Object.entries(DOORS)) {
      const inputs = [...(door.naming?.(world.scene.seen) ?? []), unknown].filter((input) =>
        needsWord(name, input),
      );
      for (const input of inputs) {
        const refusal = await refusalOf(procedure(bare, name)(input));
        expect(refusal.code, `${name} ${JSON.stringify(input)}`).toBe('CONFIRM_NEEDED');
        asked += 1;
      }
    }
    expect(asked).toBeGreaterThan(8);
  });

  it('an agent’s queue clear cancels the normal queue and leaves the session’s queued job waiting', async () => {
    const { h, scene } = world;
    const cleared = await world.agents.cli.queue.clear();
    expect(cleared.turns.map((turn) => turn.turnId)).toEqual([scene.normalTurnId]);
    const states = async (turnId: TurnId) =>
      [
        ...(await onSide(h.client, 'normal').jobs.list({ turnId })),
        ...(await onSide(h.client, 'session').jobs.list({ turnId })),
      ]
        .map((job) => job.state)
        .sort();
    expect(await states(scene.normalTurnId)).toEqual(['cancelled']);
    expect(await states(scene.heldTurnId)).toEqual(['queued', 'running']);
  });

  it('a window fill that names the session’s uploaded picture is answered as one of an unknown picture and carries it to no window', async () => {
    const { h, agents, scene } = world;
    const photo = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 4 });
    const asset = await h.client.assets.upload({
      projectId: scene.seen.projectId,
      file: new File([new Uint8Array(photo)], 'a.png', { type: 'image/png' }),
    });
    const heard: unknown[] = [];
    const stop = h.studio.events.subscribe((event) => {
      if (event.type === 'ui.command') heard.push(event.data);
    });
    const none = 'ast_zzzzzzzzzz';
    const fill = (ref: string) =>
      outcomeOf(
        agents.cli.ui.command({
          command: { kind: 'fill', fill: { refs: [ref as typeof asset.id] } },
        }),
        [[asset.id, none]],
      );
    const [named, unknown] = await Promise.all([fill(asset.id), fill(none)]);
    stop();
    expect(named).toBe(unknown);
    expect(JSON.stringify(heard)).not.toContain(asset.id);
  });

  it('an agent’s engine stop is refused while the session’s job runs, with nothing of that job', async () => {
    const stop = await refusalOf(world.agents.cli.system.stopEngine());
    expect(stop.code).toBe('CONFLICT');
    expect(JSON.stringify(stop)).not.toContain(world.scene.seen.jobId);
    expect(JSON.stringify(stop)).not.toMatch(/\bjob\b/i);
  });

  it('an agent’s stop of the studio is refused while the session lives, in words that name nothing of it', async () => {
    const stop = await refusalOf(world.agents.cli.system.shutdown());
    expect(stop.code).toBe('CONFLICT');
    expect(JSON.stringify(stop)).not.toMatch(/anonymous/i);
    const forced = await refusalOf(world.agents.cli.system.shutdown({ force: true }));
    expect(forced.code).toBe('FORBIDDEN');
    expect(await world.h.client.anonymous.status()).toMatchObject({ active: true });
  });

  it('nothing of the session was stopped: the job runs on, the helper call answers', async () => {
    const { h, hold, scene } = world;
    hold.on = false;
    hold.release?.();
    await scene.helper;
    const states = async () =>
      (await onSide(h.client, 'session').jobs.list({ turnId: scene.heldTurnId })).map(
        (job) => job.state,
      );
    await waitFor(
      async () => (await states()).every((state) => TERMINAL_JOB_STATES.includes(state)),
      'the session turn to end',
    );
    expect(await states()).toEqual(['done', 'done']);
  });

  it.each(CLIENTS)(
    '%s is answered a call that waits for the lane as one on a project that never existed, once the lane is free',
    async (name) => {
      await walkDoors(world.agents[name], world.scene, true);
    },
  );
});
