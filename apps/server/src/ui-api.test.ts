/**
 * `ui.*` over a studio on port 0: an agent's `ui.command` reaches the window as the event `ui.command` and returns the
 * window's `ui.reply`; the front's lines reach `logs/web.log`. The window here is a listener on the studio's bus.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { useProjectsWorld } from './testing/projects-world.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

describe('ui', () => {
  it('lets an agent ask the window and carries the window its answer; the window writes the front log', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const stop = studio.events.subscribe((event) => {
      if (event.type === 'ui.command') {
        void client.ui.reply({
          id: event.data.id,
          done: true,
          result: { seen: event.data.command.kind },
        });
      }
    });
    expect(await agent.ui.command({ command: { kind: 'history' } })).toEqual({
      done: true,
      result: { seen: 'history' },
    });
    stop();
    // the window's answers and log are the window's: an agent forges neither
    await expect(agent.ui.reply({ id: 'x', done: true })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      agent.ui.log({ lines: [{ level: 'warn', source: 'console', text: 'forged' }] }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    expect(
      await client.ui.log({ lines: [{ level: 'warn', source: 'onerror', text: 'boom' }] }),
    ).toEqual({ written: 1 });
    const file = join(world.dataDir, 'logs', 'web.log');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain('boom');
  });
});
