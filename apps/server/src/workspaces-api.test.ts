/**
 * `workspaces.*` and the scoping that keeps the anonymous session from an agent, over a studio on port 0
 * with its own data dir and the stub engine. The scoping is checked over a session `anonymous.start` opens (its pictures are
 * sealed under its key; its own tests: `anonymous-api.test.ts`); a refusal that needs only the workspace plants one with
 * a second connection to the studio's database. The user is the `web` client, the agent `cli`.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

import { CLIENT_HEADER, DEFAULT_PROJECT_NAME, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { SPA_CLIENT_COOKIE } from './http/spa.ts';
import { generate, SEEDED_MAIN_NAME, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor, onSide } from './testing/studio-world.ts';

const world = useProjectsWorld();

const SESSION = 'wsp_aaaaaaaaaa';
const AT = '2026-10-28T12:00:00.000Z';

/** An anonymous session planted in the database: a workspace of kind `anonymous` holding one project. */
const openSession = (): void => {
  const db = new DatabaseSync(join(world.dataDir, 'studio.db'));
  try {
    db.exec(
      `INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('${SESSION}', 'Session', 'anonymous', 9, '${AT}')`,
    );
    db.exec(
      `INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id) VALUES ('prj_aaaaaaaaaa', 'seans', 'Session', '${join(world.base, 'session').replaceAll("'", "''")}', '${AT}', '${SESSION}')`,
    );
  } finally {
    db.close();
  }
};

describe('workspaces', () => {
  it('adds a workspace and a project into it, moves the project out and deletes the empty workspace', async () => {
    const { studio, client } = await world.start();
    const sandbox = (await client.projects.list())[0];
    if (sandbox === undefined) {
      throw new Error('a fresh studio has its sandbox');
    }
    expect(sandbox.workspaceId).toBe(MAIN_WORKSPACE_ID);

    const work = await client.workspaces.add({ name: 'Work' });
    expect((await client.workspaces.list()).map((one) => one.name)).toEqual([
      SEEDED_MAIN_NAME,
      'Work',
    ]);
    // a new workspace starts with an empty project, so generating always has a place
    expect(
      (await client.projects.list())
        .filter((one) => one.workspaceId === work.id)
        .map((one) => one.name),
    ).toEqual([DEFAULT_PROJECT_NAME]);
    const added = await client.projects.add({
      slug: 'banner',
      workspaceId: work.id,
      outputRoot: join(world.base, 'banner'),
    });
    expect(added.workspaceId).toBe(work.id);

    const moved = await client.workspaces.moveProject({
      projectId: added.id,
      workspaceId: MAIN_WORKSPACE_ID,
    });
    expect(moved.workspaceId).toBe(MAIN_WORKSPACE_ID);
    expect(await client.workspaces.delete({ id: work.id })).toEqual({
      id: work.id,
      fate: 'empty',
      projects: 0,
      frames: 0,
      trashed: 0,
    });
    expect(
      studio.events.readAfter(0).filter((event) => event.type === 'workspace.changed'),
    ).toHaveLength(3);
  });

  it('sets a workspace’s icon and colour, reads them back, resets one with null, and refuses the anonymous session', async () => {
    const { studio, client } = await world.start();
    const work = await client.workspaces.add({ name: 'Work' });
    expect(work).toMatchObject({ icon: null, color: null });
    const changes = () =>
      studio.events.readAfter(0).filter((event) => event.type === 'workspace.changed').length;
    const before = changes();

    expect(
      await client.workspaces.setLook({ id: work.id, icon: 'camera', color: 'teal' }),
    ).toMatchObject({
      icon: 'camera',
      color: 'teal',
    });
    expect(await client.workspaces.setLook({ id: work.id, color: null })).toMatchObject({
      icon: 'camera',
      color: null,
    });
    // the same look answers and sends nothing
    await client.workspaces.setLook({ id: work.id, icon: 'camera' });
    expect(changes()).toBe(before + 2);
    expect((await client.workspaces.list()).find((one) => one.id === work.id)).toMatchObject({
      icon: 'camera',
      color: null,
    });

    openSession();
    expect(await refusalOf(client.workspaces.setLook({ id: SESSION, icon: 'gem' }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'anonymous' },
    });
  });

  it('makes a project with no root in the workspace’s place: a subfolder of the gallery, else the folder set, the first free name', async () => {
    const { client } = await world.start();
    const gallery = (await client.settings.get()).pathsInForce.gallery;
    const [main] = await client.workspaces.list();
    expect(main?.folder).toBe('osnovnyi');
    const work = await client.workspaces.add({ name: 'Work' });
    expect(work).toMatchObject({ folder: 'work', storageRoot: null });

    const first = await client.projects.add({ slug: 'banner', workspaceId: work.id });
    expect(first.outputRoot.win).toBe(join(gallery, 'work', 'banner'));

    const own = join(world.base, 'Fern');
    const placed = await client.workspaces.setStorage({ id: work.id, root: own });
    expect(placed.storageRoot?.win).toBe(own);
    mkdirSync(join(own, 'poster'), { recursive: true });
    writeFileSync(join(own, 'poster', 'notes.txt'), 'the user’s');
    const second = await client.projects.add({ slug: 'poster', workspaceId: work.id });
    expect(second.outputRoot.win).toBe(join(own, 'poster-2'));
    // the existing project stays where it was
    expect((await client.projects.list()).find((one) => one.id === first.id)?.outputRoot.win).toBe(
      first.outputRoot.win,
    );

    const inside = join(first.outputRoot.win, 'sub');
    expect(
      await refusalOf(client.workspaces.setStorage({ id: work.id, root: inside })),
    ).toMatchObject({ code: 'INVALID_INPUT', data: { reason: 'overlap' } });
    const note = join(world.base, 'note.txt');
    writeFileSync(note, 'a file');
    for (const root of [note, join(note, 'sub')]) {
      expect(await refusalOf(client.workspaces.setStorage({ id: work.id, root }))).toMatchObject({
        code: 'INVALID_INPUT',
        data: { reason: 'not-a-folder' },
      });
    }
    const missing = join(world.base, 'not-yet');
    expect(
      (await client.workspaces.setStorage({ id: work.id, root: missing })).storageRoot?.win,
    ).toBe(missing);
    const noDrive = Array.from('ZYXWVUTSRQPONMLKJIHGFED').find((one) => !existsSync(`${one}:\\`));
    expect(
      await refusalOf(
        client.workspaces.setStorage({ id: work.id, root: `${noDrive ?? 'Z'}:\\place` }),
      ),
    ).toMatchObject({ code: 'INVALID_INPUT', data: { reason: 'no-drive' } });
    expect(
      (await client.workspaces.setStorage({ id: work.id, root: null })).storageRoot,
    ).toBeNull();
  });

  it('asks an agent for the user’s word to delete, and lets it add and list', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const work = await agent.workspaces.add({ name: 'Work' });

    expect(await refusalOf(agent.workspaces.delete({ id: work.id }))).toMatchObject({
      code: 'CONFIRM_NEEDED',
    });
    expect((await agent.workspaces.list()).map((one) => one.name)).toEqual([
      SEEDED_MAIN_NAME,
      'Work',
    ]);
    expect(await client.workspaces.delete({ id: work.id })).toEqual({
      id: work.id,
      fate: 'empty',
      projects: 0,
      frames: 0,
      trashed: 0,
    });
  });
});

describe('the anonymous session beside an agent', () => {
  it('is whole to the user and does not exist to an agent: lists, ids, files and writes', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start(); // a real session: its pictures are sealed under its key
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const real = await client.projects.add({ slug: 'real', outputRoot: join(world.base, 'real') });
    const session = (await client.projects.list()).find((one) => one.id === live.projectId);
    if (session === undefined) {
      throw new Error('the user sees the session');
    }
    const [hidden] = await generate(client, session, [1]);
    const [kept] = await generate(client, real, [2]);
    const [hiddenJob] = await client.jobs.list({ turnId: hidden?.turnId });
    if (hidden === undefined || kept === undefined) {
      throw new Error('the stub made no frames');
    }

    // the user sees both workspaces and both frames; scoped to a workspace he sees only its own
    expect((await client.workspaces.list()).map((one) => one.kind)).toEqual([
      'normal',
      'anonymous',
    ]);
    expect((await client.frames.list({})).items.map((one) => one.id).sort()).toEqual(
      [hidden.id, kept.id].sort(),
    );
    expect(
      (await client.frames.list({ workspaceId: live.workspaceId })).items.map((one) => one.id),
    ).toEqual([hidden.id]);

    // the agent's lists leave it out
    expect((await agent.workspaces.list()).some((one) => 'kind' in one)).toBe(false);
    expect((await agent.projects.list()).map((one) => one.slug)).toContain('real');
    expect((await agent.projects.list()).map((one) => one.slug)).not.toContain(session.slug);
    expect((await agent.frames.list({})).items.map((one) => one.id)).toEqual([kept.id]);
    expect((await agent.jobs.list({})).map((one) => one.projectId)).toEqual([real.id]);

    // its ids and writes answer as ids that never existed: every door is walked in anonymous-closed-api.test.ts
    expect(await refusalOf(agent.frames.get({ id: hidden.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });

    // its files and live previews answer 404 to an agent's client and to a request with no header (curl, a script),
    // 200 to the user's client and to the SPA's own `<img>`: no header, but the browser's `Sec-Fetch-Site: same-origin`
    // or, over plain http to a LAN address where the browser sends no fetch metadata, the page's cookie
    const file = (headers: Record<string, string>) =>
      fetch(`${studio.url}/files/${hidden.id}`, { headers });
    expect((await file({ [CLIENT_HEADER]: 'cli' })).status).toBe(404);
    expect((await file({})).status).toBe(404);
    expect((await fetch(`${studio.url}/jobs/${String(hiddenJob?.id)}/preview`)).status).toBe(404);
    expect((await file({ [CLIENT_HEADER]: 'web' })).status).toBe(200);
    expect((await file({ 'sec-fetch-site': 'same-origin' })).status).toBe(200);
    expect((await file({ cookie: `${SPA_CLIENT_COOKIE}=web` })).status).toBe(200);
  });

  it('keeps the session’s events off an agent’s stream, replayed from the start, and on the user’s', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start(); // a real session: its pictures are sealed under its key
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const real = await client.projects.add({ slug: 'real', outputRoot: join(world.base, 'real') });
    const session = (await client.projects.list()).find((one) => one.id === live.projectId);
    if (session === undefined) {
      throw new Error('the user sees the session');
    }
    await generate(client, session, [1]);
    await generate(client, real, [2]);
    // the newest event, a studio-wide one every caller gets (a window on one side hears no workspace of the other)
    await client.settings.set({ llm: { temperature: 0.4 } });

    const replay = async (caller: typeof client) => {
      const newest = studio.events.bounds()?.newest ?? 0;
      const events = [];
      for await (const event of await caller.events(undefined, { lastEventId: '0' })) {
        events.push(event);
        if (event.id >= newest) {
          break;
        }
      }
      return events;
    };
    const lead = await replay(onSide(client, 'session'));
    const seen = await replay(agent);

    expect(lead.some((event) => event.workspaceId === live.workspaceId)).toBe(true);
    expect(seen.some((event) => event.workspaceId === live.workspaceId)).toBe(false);
    expect(seen.some((event) => event.type === 'job.updated')).toBe(true);
    expect(seen.length).toBeLessThan(lead.length);
  });
});
