import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';

import { loadConfig } from '../config.ts';
import { createApp } from '../create-app.ts';
import { startFakeOpenAi } from './fake-openai-server.ts';
import { useTestDataDir } from './network-kit.ts';
import { noGpu } from './no-gpu.ts';
import { clientFor as studioClientFor } from './studio-world.ts';

import type { StudioApp } from '../create-app.ts';
import type { FakeOpenAi } from './fake-openai-server.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

/** A client of the studio's API. */
export type PromptClient = ContractRouterClient<ApiContract>;

/** A client that names itself as an agent (the test client header). */
const agentClientFor = (url: string): PromptClient =>
  studioClientFor(url, { [CLIENT_HEADER]: 'test' });

/** The system message of the `call`th chat request a fake OpenAI server got. */
export const systemOf = (fake: FakeOpenAi, call: number): string => {
  const chats = fake.requests.filter((request) => request.method === 'POST');
  const body = chats[call]?.body as { messages: { content: string }[] } | undefined;
  return body?.messages[0]?.content ?? '';
};

/**
 * Sets up a studio over a fake OpenAI server for the tests of a file: a data dir per test, every app and fake closed after it. `start`
 * writes `config.json` with the fake's address (`llm` merged into its `llm` section, `config` beside it) and starts the studio on port 0.
 */
export const usePromptStudio = () => {
  const apps: StudioApp[] = [];
  const fakes: FakeOpenAi[] = [];
  const dataDir = useTestDataDir('server-prompt-', async () => {
    await Promise.all(apps.splice(0).map((app) => app.stop()));
    await Promise.all(fakes.splice(0).map((fake) => fake.close()));
  });

  const launch = async () => {
    const app = createApp(await loadConfig({ dataDir: dataDir(), port: 0 }), { gpu: noGpu });
    apps.push(app);
    const studio = await app.start();
    return { client: agentClientFor(studio.url), lead: studioClientFor(studio.url) };
  };

  const start = async (
    fakeInit: { answer?: string; models?: string[] },
    llm: object = {},
    config: object = {},
  ) => {
    const fake = await startFakeOpenAi(fakeInit);
    fakes.push(fake);
    writeFileSync(
      join(dataDir(), 'config.json'),
      JSON.stringify({ llm: { baseUrl: fake.baseUrl, ...llm }, ...config }),
    );
    return { fake, ...(await launch()) };
  };

  return {
    start,
    fakes,
    track: (fake: FakeOpenAi) => fakes.push(fake),
  };
};
