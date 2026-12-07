/**
 * The anonymous session lives in the server's memory over a studio on port 0 with its own data dir
 * and the stub engine: its rows, prompts and events are in a database in memory beside `studio.db`, so the files of
 * `studio.db` never hold a byte of it; an agent's reads see nothing of it; the event stream runs on across its life with one
 * numbering. The user is the `web` client, the agent `cli`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { waitFor } from '@onart/contracts/testing';
import { useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { generateIn, SESSION_MARKER } from './testing/session-jobs.ts';
import { clientFor, onSide } from './testing/studio-world.ts';
import { makeSampleImage } from '@onart/infra/testing';

import type { Client } from './testing/studio-world.ts';
import type { Job, StudioEvent } from '@onart/contracts';

const world = useProjectsWorld();

/** The files of `studio.db` that hold its bytes: the database, its write-ahead log and its shared-memory index. */
const DATABASE_FILES = ['studio.db', 'studio.db-wal', 'studio.db-shm'];

/** The files of the database that hold any of `needles`, read from disk as they are now. */
const holding = (needles: readonly string[]): string[] =>
  DATABASE_FILES.filter((name) => {
    const path = join(world.dataDir, name);
    return existsSync(path) && needles.some((needle) => readFileSync(path).includes(needle));
  });

/** The ids a job names that only the session knows: the job, its turn and its thread. */
const idsOfJob = (job: Job | undefined): string[] =>
  job === undefined ? [] : [job.id, job.turnId, job.threadId];

/** A normal project `real`, and a session with a ref, a marked frame and a frame to keep (a remix of the ref). */
const scene = async (client: Client) => {
  const real = await client.projects.add({
    slug: 'real',
    outputRoot: join(world.dataDir, 'projects', 'real'),
  });
  const session = await client.anonymous.start();
  const photo = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 4 });
  const ref = await client.assets.upload({
    projectId: session.projectId,
    file: new File([new Uint8Array(photo)], 'ref.png', { type: 'image/png' }),
  });
  const marked = await generateIn(client, session, `a coin, ${SESSION_MARKER}`);
  const kept = await generateIn(client, session, 'a kept coin', { mode: 'remix', refs: [ref.id] });
  return { real, session, marked, kept, ref };
};

/** The events one client's stream carries, from the start of the log, live ones too. */
const watch = (client: Client) => {
  const control = new AbortController();
  const seen: StudioEvent[] = [];
  const opened = (async () => {
    for await (const event of await client.events(undefined, {
      lastEventId: '0',
      signal: control.signal,
    })) {
      seen.push(event);
    }
  })();
  return {
    through: (id: number) =>
      waitFor(
        () => seen.some((event) => event.id >= id),
        `the stream to reach event ${String(id)}`,
      ),
    stop: async (): Promise<StudioEvent[]> => {
      control.abort();
      await opened.catch(() => undefined); // an aborted stream ends with its abort: nothing is lost by that
      return seen;
    },
  };
};

describe('a session’s whole life', () => {
  it('leaves no row and no marker prompt in studio.db, its -wal or its -shm: generate, keep, delete, end', async () => {
    const { client } = await world.start();
    const { real, session, marked, kept, ref } = await scene(client);
    const frameId = marked?.frameId ?? 'frm_0000000000';
    const own = [
      SESSION_MARKER,
      session.workspaceId,
      session.projectId,
      frameId,
      ...idsOfJob(marked),
      ref.id,
    ];
    expect(holding([real.id])).not.toEqual([]); // the look reaches the live bytes of a normal project's row
    expect(holding(own)).toEqual([]);

    // keep one frame in a project: it becomes a normal frame, whose row is the studio's now
    const keptId = kept?.frameId ?? 'frm_0000000000';
    await client.frames.move({ ids: [keptId], projectId: real.id });
    expect(holding([keptId])).not.toEqual([]);
    expect(holding([...own, ...idsOfJob(kept)])).toEqual([]);

    // delete one for good (the session takes no trash), then end the session
    await client.frames.purge({ ids: [frameId] });
    expect(holding(own)).toEqual([]);
    expect(await client.anonymous.end({ discard: true })).toEqual({ ended: true });
    expect(holding(own)).toEqual([]);
    expect((await client.frames.get({ id: keptId })).projectId).toBe(real.id);
  });

  it('shows an agent nothing of it in a list or a lookup, and the user all of it', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const { real, session, marked } = await scene(client);
    const frameId = marked?.frameId ?? 'frm_0000000000';
    const own = [SESSION_MARKER, session.workspaceId, session.projectId, frameId];

    const seenByAgent = JSON.stringify([
      await agent.projects.list(),
      await agent.workspaces.list(),
      await agent.frames.list({}),
      await agent.jobs.list({}),
      await agent.queue.status(),
    ]);
    expect(own.filter((needle) => seenByAgent.includes(needle))).toEqual([]);
    expect(seenByAgent).toContain(real.id);
    expect(await refusalOf(agent.frames.get({ id: frameId }))).toMatchObject({ code: 'NOT_FOUND' });

    const seenByLead = JSON.stringify([
      await client.projects.list(),
      await client.frames.list({}),
      await onSide(client, 'session').jobs.list({}),
    ]);
    expect(own.filter((needle) => !seenByLead.includes(needle))).toEqual([]);
    expect(seenByLead).toContain(real.id);
  });
});

describe('the event stream across a session’s life', () => {
  it('keeps ids ascending on every side, shows each side only its own workspace’s events, and gives an agent none of the session’s', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const normal = watch(client);
    const inSession = watch(onSide(client, 'session'));
    const agents = watch(agent);

    const { real, session, kept } = await scene(client);
    await client.frames.move({ ids: [kept?.frameId ?? 'frm_0000000000'], projectId: real.id });
    expect(await client.anonymous.end({ discard: true })).toEqual({ ended: true });
    // the last event of the log is one the studio keeps: the session's own are gone with its database
    const last = await client.projects.add({
      slug: 'after',
      outputRoot: join(world.dataDir, 'projects', 'after'),
    });
    // a studio-wide event closes the log for every side (the session side hears no normal project's)
    await client.settings.set({ llm: { temperature: 0.4 } });
    const newest = studio.events.bounds()?.newest ?? 0;
    await normal.through(newest);
    await inSession.through(newest);
    await agents.through(newest);
    const [seenByNormal, seenBySession, seenByAgent] = [
      await normal.stop(),
      await inSession.stop(),
      await agents.stop(),
    ];

    for (const seen of [seenByNormal, seenBySession, seenByAgent]) {
      const ids = seen.map((event) => event.id);
      expect(ids).toEqual(ids.toSorted((a, b) => a - b));
    }
    // the session side hears its workspace's events across its two databases, and none of a normal workspace's
    const ofSession = seenBySession.filter((event) => event.workspaceId === session.workspaceId);
    expect(ofSession.map((event) => event.type)).toContain('workspace.changed');
    expect(ofSession.length).toBeGreaterThan(2);
    expect(
      seenBySession.some((event) => event.type === 'project.created' && event.data.id === real.id),
    ).toBe(false);
    expect(
      studio.events.readAfter(0).filter((event) => event.workspaceId === session.workspaceId),
    ).toEqual([]);

    // the normal side and an agent hear nothing that names the session
    for (const seen of [seenByNormal, seenByAgent]) {
      expect(JSON.stringify(seen)).not.toContain(session.projectId);
      expect(JSON.stringify(seen)).not.toContain(session.workspaceId);
      expect(
        seen.some((event) => event.type === 'project.created' && event.data.id === real.id),
      ).toBe(true);
      expect(
        seen.some((event) => event.type === 'project.created' && event.data.id === last.id),
      ).toBe(true);
    }
  });
});
