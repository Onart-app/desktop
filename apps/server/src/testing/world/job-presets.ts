/**
 * The presets of a job that fails while it runs: the stub engine raises `ENGINE_FAILED` before a sampler step, so the
 * frame's «Не вдалося» record and the failed job's row can be walked in a scene with no GPU. The fake ComfyUI (the Qwen
 * model) is not played; submit with the stub model.
 */
import { ENGINE_FAILURE_KINDS } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';

import type { EngineFailedDetails, QueueTurnProgress, TurnId } from '@onart/contracts';
import { countOf } from './query-count.ts';
import { cliAgentClient, sandboxOf, STUB, webClient } from './scene-kit.ts';

import type { Preset } from './presets.ts';
import type { World } from './world.ts';
import type { Client } from '../studio-world.ts';

/** The sampler steps of a stub job: a failure may come before any of them. */
const STEPS_MAX = 20;

const isKind = (value: string): value is EngineFailedDetails['kind'] =>
  (ENGINE_FAILURE_KINDS as readonly string[]).includes(value);

/** The failure kind a query names (`?kind=`, default `other`), or a refusal. */
const kindOf = (query: URLSearchParams): EngineFailedDetails['kind'] => {
  const raw = query.get('kind') ?? 'other';
  if (!isKind(raw)) {
    throw new Error(`?kind= must be one of ${ENGINE_FAILURE_KINDS.join(', ')}`);
  }
  return raw;
};

/** The sampler step the failure comes before (`?step=`, default 2: one step is done), or a refusal. */
const stepOf = (query: URLSearchParams): number =>
  countOf(query, 'step', 2, { min: 1, max: STEPS_MAX });

/** The stub's pace while the busy queue's first frames are made: fast, yet each job lasts long enough to be caught running. */
const QUICK_STEP_MS = 150;

/** The prompts of the busy queue's requests: the one in work, a short one waiting, an agent's long one waiting. */
const BUSY_PROMPTS = {
  work: 'a lighthouse at dusk, oil on canvas',
  waiting: 'a red bicycle against a white wall',
  agent:
    'a quiet harbour town in the early morning fog, fishing boats tied along the stone pier, gulls over the water, soft pastel light, wide angle, film grain',
} as const;

/** A turn's progress in the queue's spell, once the studio counts it. */
const turnOf = async (world: World, turnId: TurnId): Promise<QueueTurnProgress | undefined> =>
  (await world.client.system.status()).queue.turns.find((turn) => turn.turnId === turnId);

/**
 * The busy queue, on a queue emptied first: a request of `frames` stub frames whose `made + 1`-th runs at `stepMs` a step (the first `made` run fast, the first of
 * them failing when `fail`), then a request of two frames from the SPA and an agent's request with a long prompt waiting behind it, and,
 * where the helper is the studio's, a call to it waiting for the GPU. Answers the turns and whether the call was asked.
 */
const busyQueue = async (
  world: World,
  {
    frames,
    made,
    stepMs,
    fail,
    alone,
  }: { frames: number; made: number; stepMs: number; fail: boolean; alone: boolean },
) => {
  const client = webClient(world);
  const project = await sandboxOf(client);
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'queue' });
  const submit = async (who: Client, prompt: string, count: number, first: number) =>
    (
      await who.generate.submit({
        projectId: project.id,
        threadId: thread.id,
        model: STUB,
        mode: 'pattern',
        profile: 'sketch',
        prompt,
        seeds: Array.from({ length: count }, (_, n) => first + n),
        force: true,
      })
    ).turnId;
  // the busy queue is the only work: what an earlier run left waiting or running goes first
  const { running } = await client.queue.status();
  await client.queue.clear();
  if (running !== null) {
    await client.jobs.cancel({ id: running });
  }
  // with nothing made first, the request's first frame is the slow one
  world.switches.stubStepMs = made === 0 ? stepMs : QUICK_STEP_MS;
  world.switches.jobFailure = fail && made > 0 ? { kind: 'other', atStep: 1 } : undefined;
  const work = await submit(client, BUSY_PROMPTS.work, frames, 801);
  if (made > 0) {
    await madeQuickly(world, work, { made, stepMs, fail });
  }
  if (alone) {
    return { turns: { work }, llmCall: false };
  }
  const waiting = await submit(client, BUSY_PROMPTS.waiting, 2, 901);
  const agent = await submit(cliAgentClient(world, 'claude'), BUSY_PROMPTS.agent, 1, 951);
  return { turns: { work, waiting, agent }, llmCall: await askHelper(world, client) };
};

/** Waits until `made` frames of the turn are over at the quick pace (the first failing when `fail`), the next one starting at `stepMs`. */
const madeQuickly = async (
  world: World,
  work: TurnId,
  { made, stepMs, fail }: { made: number; stepMs: number; fail: boolean },
): Promise<void> => {
  const over = async (count: number): Promise<boolean> => {
    const turn = await turnOf(world, work);
    return turn !== undefined && turn.done + turn.failed >= count;
  };
  if (fail) {
    // the stub reads the failure when a job starts: once the first one runs, the rest run through
    await waitFor(
      async () => (await world.client.queue.status()).running !== null,
      'the first frame to start',
    );
    world.switches.jobFailure = undefined;
  }
  // the pace is read when a job starts: slow it while the last quick frame runs, so the next one is the slow one
  await waitFor(() => over(made - 1), 'the frames before the last quick one');
  world.switches.stubStepMs = stepMs;
  await waitFor(() => over(made), 'the quick frames');
};

/** Where the helper is the studio's, asks it for a prompt fix, which waits behind the running frame; true when it was asked. */
const askHelper = async (world: World, client: Client): Promise<boolean> => {
  const helper = await world.client.llm.server();
  if (helper.source !== 'studio' || helper.state === 'no-model') {
    return false;
  }
  // the answer is nobody's: the call only has to stand in the queue, and its end (or its cancel) is not an error to anyone
  void client.prompt
    .correct({ positive: BUSY_PROMPTS.work, instruction: 'warmer light' })
    .catch(() => undefined);
  await waitFor(
    async () => (await world.client.system.status()).queue.llm.length > 0,
    'the call to the helper to queue',
  );
  return true;
};

/** The job presets by name. */
export const JOB_PRESETS: Readonly<Record<string, Preset>> = {
  'jobs/queue-busy': {
    about:
      'the queue at work: a request of 8 stub frames runs its 4th (`?frames=`, `?made=` frames before it; `?fail=1` fails the first: «1 помилка») at `?ms=` a step (default 6000), a request of 2 frames and an agent’s request with a long prompt wait behind it (`?alone=1`: none), and where the helper is the studio’s (scene `llm`) a call to it waits for the GPU; `stub/slow?ms=0` lets them run out',
    run: (world, query) =>
      busyQueue(world, {
        frames: countOf(query, 'frames', 8, { min: 1, max: 32 }),
        made: countOf(query, 'made', 3, { min: 0, max: 31 }),
        stepMs: countOf(query, 'ms', 6000, { min: 0, max: 60_000 }),
        fail: query.get('fail') === '1',
        alone: query.get('alone') === '1',
      }),
  },
  'jobs/fail-running': {
    about:
      'every stub job fails while it runs (`ENGINE_FAILED`, `?kind=oom|cuda|other|not-loaded`, default other, before sampler step `?step=`, default 2): a failed job’s record can be walked; `?off=1` lets jobs run through again',
    run: (world, query) => {
      world.switches.jobFailure =
        query.get('off') === '1' ? undefined : { kind: kindOf(query), atStep: stepOf(query) };
      return Promise.resolve({ jobFailure: world.switches.jobFailure ?? null });
    },
  },
};
