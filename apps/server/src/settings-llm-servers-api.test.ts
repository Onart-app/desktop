/**
 * `settings.set` for the assistant's servers on a studio started on port 0 with its own data dir: what a change names by a server's id acts
 * on that server, whichever one the assistant runs on when the change arrives.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';
import { useTestDataDir } from './testing/network-kit.ts';

import type { StudioApp } from './create-app.ts';

const apps: StudioApp[] = [];
const dataDir = useTestDataDir('server-llm-servers-', async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
});

/** A studio whose `config.json` holds `llm` as its assistant section. */
const start = async (llm: object) => {
  writeFileSync(join(dataDir(), 'config.json'), JSON.stringify({ llm }));
  const app = createApp(await loadConfig({ dataDir: dataDir(), port: 0 }), { gpu: noGpu });
  apps.push(app);
  return clientFor((await app.start()).url);
};

/** The servers `config.json` holds. */
const stored = (): { id: string; sampling?: object }[] =>
  (
    JSON.parse(readFileSync(join(dataDir(), 'config.json'), 'utf8')) as {
      llm: { servers: { id: string; sampling?: object }[] };
    }
  ).llm.servers;

describe('the values of a server', () => {
  it('are set by its id, on that server whichever one the assistant runs on when the change arrives', async () => {
    const client = await start({
      source: 'external',
      servers: [
        { id: 'llm-1', address: 'http://127.0.0.1:8080/v1' },
        { id: 'llm-2', address: 'http://10.0.0.7:8080/v1' },
      ],
      active: 'llm-1',
      serversMade: 2,
    });

    // a knob moved on the first server's page reaches the studio after the assistant was put on the second
    await client.settings.set({ llm: { active: 'llm-2' } });
    const set = await client.settings.set({
      llm: { serverSampling: { id: 'llm-1', sampling: { topK: 20 } } },
    });
    expect(stored().map((one) => one.sampling)).toEqual([{ topK: 20 }, undefined]);
    expect(set.llm).toMatchObject({ active: 'llm-2' });
    expect(set.llm).not.toHaveProperty('sampling');

    // no value left forgets them; a server that is gone takes nothing and changes nothing
    await client.settings.set({ llm: { serverSampling: { id: 'llm-1', sampling: {} } } });
    await client.settings.set({ llm: { serverSampling: { id: 'llm-9', sampling: { topK: 5 } } } });
    expect(stored().map((one) => one.sampling)).toEqual([undefined, undefined]);
  });
});
