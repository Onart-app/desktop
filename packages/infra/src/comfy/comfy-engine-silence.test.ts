import { AppError } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';
import { TEST_LOADERS } from './testing/loader-table.ts';

import type { PreparedEngine } from './testing/engine-harness.ts';
import type { FakeComfy } from './testing/fake-comfy-server.ts';

let fake: FakeComfy | undefined;
let prepared: PreparedEngine | undefined;
let engine: ReturnType<typeof makeComfyEngine> | undefined;
afterEach(async () => {
  await engine?.close();
  await fake?.close();
  await prepared?.clean();
  engine = undefined;
  fake = undefined;
  prepared = undefined;
});

/** An engine over a fake whose next prompt runs silent; the watchdog and the other bounds are the test's. */
const setup = async (options: Partial<Parameters<typeof makeComfyEngine>[0]>) => {
  const recorded = await loadFixture('load-save');
  const comfy = await startFakeComfy(recorded);
  const engineDir = await prepareEngine(recorded);
  fake = comfy;
  prepared = engineDir;
  const made = makeComfyEngine({
    supervisor: standIn(comfy.port),
    engineDir: engineDir.engineDir,
    clientId: 'studio-client',
    loaders: TEST_LOADERS,
    ...options,
  });
  engine = made;
  const run = (): Promise<unknown> =>
    made.run(engineDir.job, new AbortController().signal, () => undefined);
  return { comfy, quiet: comfy.silentRun(), run };
};

const failure = (promise: Promise<unknown>): Promise<AppError> =>
  promise.then(
    () => {
      throw new Error('expected a failure');
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(AppError);
      return error as AppError;
    },
  );

describe('a prompt that sends no word', () => {
  it('waits while the engine lists it, and finishes with the frame once its messages come', async () => {
    const { quiet, run } = await setup({ watchdogMs: 50 });

    const running = run();
    await quiet.asked; // the engine was asked, said it works, and the run kept waiting
    quiet.release();

    expect(await running).toMatchObject({ outputs: [expect.anything()] });
  });

  it('fails ENGINE_UNAVAILABLE silent when the engine does not answer its queue', async () => {
    const { comfy, run } = await setup({ watchdogMs: 50, queueAskMs: 50 });
    comfy.holdQueue();

    const error = await failure(run());

    expect(error.code).toBe('ENGINE_UNAVAILABLE');
    expect(error.message).toMatch(/no message/);
    expect(error.details).toEqual({ kind: 'silent' }); // core's recovery does not stop an engine that may only be slow
  });

  it('is cancelled and fails ENGINE_FAILED stalled past the stall bound while the engine lists it', async () => {
    const { comfy, run } = await setup({ watchdogMs: 20, stallMs: 60 });

    const error = await failure(run());

    expect(error.code).toBe('ENGINE_FAILED');
    expect(error.details).toMatchObject({ kind: 'stalled', minutes: 1 });
    await waitFor(
      () => comfy.requests.some((r) => r.method === 'POST' && r.path === '/interrupt'),
      'the cancel of the stalled prompt',
    );
  });
});
