import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { fakeAgentHost, onlyStart } from './testing/fakes-instance.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};

describe('the agent API on the user’s window and his anonymous session', () => {
  it('asks anonymous.status whether the session lives, and counts a studio that does not answer as living', async () => {
    const host = fakeAgentHost();
    const { ports, api } = fakeShell();
    await startShell({ ...ports, agent: host }, { ...CONFIG, agent: { port: 9260 } });
    const { sessionLives } = onlyStart(host);

    api.anonymousAnswer = false;
    expect(await sessionLives()).toBe(false);
    api.anonymousAnswer = true;
    expect(await sessionLives()).toBe(true);
    api.anonymousAnswer = undefined;
    expect(await sessionLives()).toBe(true);
  });
});
