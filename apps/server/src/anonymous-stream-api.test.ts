/**
 * What an agent's event stream carries while the anonymous session lives, over a studio on port 0 with its own data dir
 * and the stub engine: no window command (an agent's command names a stand-in where it named the session), and no trace of a
 * session job in a replay, whose queue counts are each side's as they were when the status was published.
 */
import { CLIENT_HEADER } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { collect } from './testing/agent-doors.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { clientFor } from './testing/studio-world.ts';

import type { RunningStudio } from './create-app.ts';

const world = useProjectsWorld();

describe('what an agent’s event stream carries while a session lives', () => {
  /** The id of the newest event of `type` the studio holds: an agent's stream that reaches it has heard all before it. */
  const newestOf = (studio: RunningStudio, type: string): number =>
    studio.events.readAfter(0).findLast((event) => event.type === type)?.id ?? 0;

  it('never carries a window command: the command an agent sent names a stand-in for a session id', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const stream = collect(agent, 'cli');
    const sent = new AbortController();

    const answer = agent.ui
      .command(
        { command: { kind: 'show', show: { project: live.projectId } } },
        { signal: sent.signal },
      )
      .catch(() => undefined);
    await waitFor(() => newestOf(studio, 'ui.command') > 0, 'the command to be published');
    sent.abort();
    await answer;
    // the call's own record comes after the command, and an agent hears it
    await stream.through(newestOf(studio, 'ui.command'));

    const types = (await stream.stop()).map((event) => (event as { type: string }).type);
    expect(types).not.toContain('ui.command');
  });

  it('replays nothing of a session job that has ended to a stream opened at the start of the log', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start();
    const project = (await client.projects.list()).find((one) => one.id === live.projectId);
    if (project === undefined) {
      throw new Error('the user sees the session');
    }
    const [frame] = await generate(client, project, [1]);
    expect(frame).toBeDefined();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });

    const stream = collect(agent, 'cli');
    await stream.through(newestOf(studio, 'queue.status'));
    const statuses = (await stream.stop()).filter(
      (event) => (event as { type: string }).type === 'queue.status',
    );

    expect(statuses.length).toBeGreaterThan(0);
    for (const status of statuses) {
      expect((status as { data: unknown }).data).toMatchObject({
        running: null,
        queued: 0,
        waitingGpu: 0,
        waitingModel: 0,
        turns: [],
        spell: null,
      });
    }
  });
});
