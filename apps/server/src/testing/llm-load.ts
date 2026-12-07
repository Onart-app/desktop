import { serverStatus } from './llm-world.ts';
import { waitFor } from '@onart/contracts/testing';

import type { LlmHarness } from './llm-world.ts';
import type { Client } from './studio-world.ts';

/**
 * Waits until the memory table has settled the helper as loaded and free. The server reads `ready` a moment before the lane
 * records the part `loaded`: an unload asked in that gap is refused as `busy`, and a load judged in it sees a helper that
 * cannot be parked.
 */
export const waitHelperSettled = (client: Client): Promise<void> =>
  waitFor(async () => {
    const part = (await client.memory.status({})).parts.find((one) => one.key === 'llm');
    return part?.state === 'loaded' && part.use === null;
  }, 'the helper to be settled as loaded');

/**
 * Loads the studio's helper the way the user does (`memory.load({ llm })`: a call never starts the server by
 * itself) and waits until the server is ready and the memory table has settled the part as loaded and free: the server reads
 * `ready` a moment before the lane records the part `loaded`, and an unload asked in that gap is refused as `busy`. Resolves
 * with the act's answer.
 */
export const loadLlm = async (h: LlmHarness) => {
  const answer = await h.client.memory.load({ targets: [{ llm: true }], to: 'vram' });
  if (answer.refused.length === 0) {
    await waitFor(async () => (await serverStatus(h)).state === 'ready', 'the helper to be ready');
    await waitHelperSettled(h.client);
  }
  return answer;
};
