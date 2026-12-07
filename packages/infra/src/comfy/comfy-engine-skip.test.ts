import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';
import { TEST_LOADERS } from './testing/loader-table.ts';

import type { ComfyFixture, FakeComfy, FakeComfyOptions } from './testing/fake-comfy-server.ts';
import type { PreparedEngine } from './testing/engine-harness.ts';
import type { EngineProgress } from '@onart/core';

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((clean) => clean()));
});

/**
 * An engine over the fake whose recorded run is held just before its first `executed`: the tail (the save and the success) flows
 * only when the fake honours a skip, as the sampler's stop lets the graph go on. The graph has one sampler pass, and the fake
 * engine has the pack's skip node unless `skipNode` says it has not.
 */
const setup = async (skip: FakeComfyOptions['skip'], skipNode = true) => {
  const recorded: ComfyFixture = await loadFixture('load-save');
  const held: ComfyFixture = {
    ...recorded,
    interruptAfter: recorded.run.findIndex((message) => message.type === 'executed') - 1,
    graph: {
      ...recorded.graph,
      '98': { class_type: 'KSampler', inputs: { model: ['1', 0], sampler_name: 'euler' } },
    },
  };
  const fake: FakeComfy = await startFakeComfy(held, {
    ...(skip === undefined ? {} : { skip }),
    skipNode,
  });
  const prepared: PreparedEngine = await prepareEngine(held);
  const engine = makeComfyEngine({
    supervisor: standIn(fake.port),
    engineDir: prepared.engineDir,
    loaders: TEST_LOADERS,
  });
  cleanups.push(
    () => engine.close(),
    () => fake.close(),
    () => prepared.clean(),
  );
  const progress: EngineProgress[] = [];
  const begun = Promise.withResolvers<undefined>();
  const controller = new AbortController();
  const run = engine.run(prepared.job, controller.signal, (report) => {
    progress.push(report);
    if (report.nodeType !== undefined) {
      begun.resolve(undefined);
    }
  });
  await begun.promise;
  return { engine, fake, prepared, progress, run, controller };
};

/** The graph the fake received at `POST /prompt`. */
const postedGraph = (fake: FakeComfy): Record<string, { class_type: string; inputs: unknown }> =>
  (fake.requests.find((request) => request.path === '/prompt')?.body as { prompt: never }).prompt;

describe('ComfyUI engine skip', () => {
  it('splices the skip node before the sampler of an engine that has it, and the progress says skippable', async () => {
    const { engine, fake, prepared, progress, run } = await setup({ stepsDone: 3, stepsTotal: 4 });

    const answer = await engine.skip?.(prepared.job.jobId);
    const result = await run;

    const graph = postedGraph(fake);
    const [id] = Object.keys(graph).filter((key) => graph[key]?.class_type === 'OnartSkippable');
    expect(graph[id ?? '']?.inputs).toEqual({ model: ['1', 0] });
    expect(graph['98']?.inputs).toMatchObject({ model: [id, 0] });
    expect(answer).toEqual({ stepsDone: 3, stepsTotal: 4 });
    const post = fake.requests.find((request) => request.path === '/prompt');
    const asked = fake.requests.find((request) => request.path === '/onart/skip');
    expect(asked?.body).toEqual({ prompt_id: (post?.body as { prompt_id: string }).prompt_id });
    expect(result.skipped).toEqual({ stepsDone: 3, stepsTotal: 4 });
    expect(progress.some((report) => report.skippable === true)).toBe(true);
  });

  it('posts the graph as it is to an engine without the node, and the progress is not skippable', async () => {
    const { fake, prepared, progress, run, controller } = await setup(undefined, false);

    expect(postedGraph(fake)).toEqual(prepared.job.payload);
    expect(progress.some((report) => report.skippable === true)).toBe(false);
    controller.abort();
    await run.catch(() => undefined);
  });

  it('turns the engine’s refusal into its reason', async () => {
    const { engine, prepared, run, controller } = await setup({ refuse: 'last_step' });

    await expect(engine.skip?.(prepared.job.jobId)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'skip-last-step' },
    });
    controller.abort();
    await run.catch(() => undefined);
  });

  it('refuses a job it never posted as not running, without calling the engine', async () => {
    const { engine, fake, run, controller } = await setup({ stepsDone: 3, stepsTotal: 4 });

    await expect(engine.skip?.('job_0000000099')).rejects.toMatchObject({
      details: { reason: 'skip-not-running' },
    });
    expect(fake.requests.some((request) => request.path === '/onart/skip')).toBe(false);
    controller.abort();
    await run.catch(() => undefined);
  });
});
