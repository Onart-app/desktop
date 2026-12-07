/**
 * The `sealed` scene: the anonymous session and a normal project both hold work at once, and the stub is slow
 * enough that it stays: the session has a job running and others waiting, the sandbox has jobs waiting behind them. A window
 * on either side then reads its own work in full and the other's as one opaque row; `queue.status`, `jobs.list`, the
 * memory and the stream are all there to look at from both. The session stays open (an «Анонімний сеанс» in the user's menu).
 */
import { onSide } from '../studio-world.ts';
import { sandboxOf, STUB, webClient } from './scene-kit.ts';
import { waitFor } from '@onart/contracts/testing';

import type { World } from './world.ts';

/** How long one step of the slow stub takes in this scene: a job lasts long enough to look at, shoot and walk both sides. */
export const SEALED_STEP_MS = 2500;

/** The seeds of each side's turn: the first of the session's runs, the rest wait behind it. */
const SEEDS = [301, 302, 303] as const;

/** The scene: a session turn that runs first, then a normal turn of the sandbox waiting for the lane. */
export const sealedScene = async (world: World): Promise<void> => {
  // the user's own window: the session is his alone, an agent's client would never see it
  const client = webClient(world);
  const session = await client.anonymous.start();
  const sessionThread = await client.threads.ensure({ projectId: session.projectId, slug: 'main' });
  await client.generate.submit({
    projectId: session.projectId,
    threadId: sessionThread.id,
    model: STUB,
    mode: 'pattern',
    profile: 'sketch',
    prompt: 'a session coin, seen by nobody else',
    seeds: [...SEEDS],
  });
  // the session's first job holds the lane before the normal side queues behind it
  await waitFor(
    async () => (await onSide(client, 'session').queue.status()).running !== null,
    'the session job to run',
  );
  const sandbox = await sandboxOf(client);
  const thread = await client.threads.ensure({ projectId: sandbox.id, slug: 'sealed' });
  await client.generate.submit({
    projectId: sandbox.id,
    threadId: thread.id,
    model: STUB,
    mode: 'pattern',
    profile: 'sketch',
    prompt: 'a normal fox waiting its turn',
    seeds: [...SEEDS],
  });
};
