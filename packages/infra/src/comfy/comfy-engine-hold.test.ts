import { setTimeout as sleep } from 'node:timers/promises';

import { AppError } from '@onart/contracts';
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

/** The job watchdog of the engine under test: a run that hears nothing for this long has failed. */
const WATCHDOG_MS = 100;

describe('holding a part in the engine', () => {
  it('lets a hold stay silent past the job watchdog: it reads a file with no word, and only its own limit or an abort ends it', async () => {
    // the 'interrupt' exchange goes silent after its tenth message, as a load of a big file does
    const recorded = await loadFixture('interrupt');
    fake = await startFakeComfy(recorded);
    prepared = await prepareEngine(recorded);
    engine = makeComfyEngine({
      supervisor: standIn(fake.port),
      engineDir: prepared.engineDir,
      clientId: 'studio-client',
      loaders: TEST_LOADERS,
      watchdogMs: WATCHDOG_MS,
    });
    const abort = new AbortController();
    const held = engine.hold?.(engine.parts?.(prepared.job) ?? [], 'vram', abort.signal);

    const outcome = await Promise.race([
      held?.then(
        () => 'ended',
        () => 'ended',
      ),
      sleep(WATCHDOG_MS * 5).then(() => 'silent'),
    ]);
    abort.abort();
    const error = await held?.then(
      () => undefined,
      (reason: unknown) => reason,
    );

    expect(outcome).toBe('silent');
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('CANCELLED');
  });
});
