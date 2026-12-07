/**
 * `anonymous.*` and the purge over a studio on port 0 with its own data dir and the stub
 * engine. Every purge path keeps a normal project with the same prompt beside the session and checks it whole after. The user
 * is the `web` client, the agent `cli`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  ANONYMOUS_PROJECT_SLUG,
  AnonymousRefusalSchema,
  CLIENT_HEADER,
  MAIN_WORKSPACE_ID,
  SubmitResultSchema,
} from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeSampleImage } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { phoneClient } from './testing/phone-client.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor, onSide } from './testing/studio-world.ts';

import type { Client } from './testing/studio-world.ts';
import type { RunningStudio } from './create-app.ts';
import type { Frame, Project } from '@onart/contracts';

const world = useProjectsWorld();

/** Every file under the preview cache, by its path below it. */
const thumbs = (): string[] => {
  const dir = join(world.dataDir, 'cache', 'thumbs');
  return existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .sort()
    : [];
};

/** What lies under `<data>/anonymous`. */
const sessionFolder = (): string[] => {
  const dir = join(world.dataDir, 'anonymous');
  return existsSync(dir) ? readdirSync(dir) : [];
};

/** The user's preview of a frame, so the cache holds it. */
const preview = async (studio: RunningStudio, frame: Frame): Promise<void> => {
  const answer = await fetch(`${studio.url}/files/${frame.id}?w=256`, {
    headers: { [CLIENT_HEADER]: 'web' },
  });
  expect(answer.status).toBe(200);
};

/**
 * A normal project `real` with one frame of the same prompt the session's frames get, previewed. Its root is the default
 * `<data>/projects/real`, beside the `<data>/anonymous/` the purge removes.
 */
const realBeside = async (studio: RunningStudio, client: Client) => {
  const real = await client.projects.add({
    slug: 'real',
    outputRoot: join(world.dataDir, 'projects', 'real'),
  });
  const [kept] = await generate(client, real, [1]);
  if (kept === undefined) {
    throw new Error('the stub made no frame');
  }
  await preview(studio, kept);
  return { real, kept, thumbs: thumbs() };
};

/** The normal project is whole: its row, its frame's row and files, and its previews. */
const expectWhole = async (
  client: Client,
  { real, kept, thumbs: previews }: { real: Project; kept: Frame; thumbs: string[] },
) => {
  expect((await client.projects.list()).map((one) => one.id)).toContain(real.id);
  expect((await client.frames.list({ projectId: real.id })).items).toEqual([kept]);
  expect(existsSync(kept.files.image.win)).toBe(true);
  expect(existsSync(kept.files.sidecar.win)).toBe(true);
  expect(thumbs()).toEqual(previews);
};

/** The session's project as the user's client lists it. */
const sessionProject = async (client: Client, projectId: Project['id']): Promise<Project> => {
  const project = (await client.projects.list()).find((one) => one.id === projectId);
  if (project === undefined) {
    throw new Error('the user sees the session');
  }
  return project;
};

describe('anonymous.start | status', () => {
  it('starts once for the user, tells only the user’s clients, and is not there for any agent', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });

    const live = await client.anonymous.start();
    expect(await client.anonymous.start()).toEqual(live);
    expect(await sessionProject(client, live.projectId)).toMatchObject({
      slug: ANONYMOUS_PROJECT_SLUG,
      outputRoot: { win: join(world.dataDir, 'anonymous', live.workspaceId, 'frames') },
    });
    const changed = studio.events
      .readAfter(0)
      .filter((event) => event.type === 'workspace.changed');
    expect(changed.map((event) => event.workspaceId)).toEqual([live.workspaceId]);

    for (const call of [
      agent.anonymous.start(),
      agent.anonymous.status(),
      agent.anonymous.end({ discard: true }),
    ]) {
      expect(await refusalOf(call)).toMatchObject({ code: 'NOT_FOUND' });
    }
    expect((await client.anonymous.status()).active).toBe(true);
  });
});

describe('the purge', () => {
  it('ends only with discard while frames remain, and takes the session alone: rows, files, previews, events, folder', async () => {
    const { studio, client } = await world.start();
    const beside = await realBeside(studio, client);
    const live = await client.anonymous.start();
    const [hidden] = await generate(client, await sessionProject(client, live.projectId), [1]);
    if (hidden === undefined) {
      throw new Error('the stub made no frame');
    }
    await preview(studio, hidden);
    // the session's preview is sealed under its own folder: it never reaches the cache
    expect(thumbs()).toEqual(beside.thumbs);
    expect(readdirSync(join(world.dataDir, 'anonymous', live.workspaceId, 'previews'))).toEqual([
      `${hidden.id}_256`,
    ]);
    expect(await client.anonymous.status()).toEqual({
      active: true,
      workspaceId: live.workspaceId,
      unsaved: 1,
    });

    const refused = await refusalOf(client.anonymous.end({ discard: false }));
    expect(refused).toMatchObject({ code: 'CONFLICT' });
    expect(AnonymousRefusalSchema.parse(refused.data)).toEqual({ reason: 'unsaved', unsaved: 1 });
    expect(existsSync(hidden.files.image.win)).toBe(true);

    expect(await client.anonymous.end({ discard: true })).toEqual({ ended: true });
    expect(await client.anonymous.status()).toEqual({ active: false, unsaved: 0 });
    expect((await client.workspaces.list()).map((one) => one.kind)).toEqual(['normal']);
    expect(await refusalOf(client.frames.get({ id: hidden.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(existsSync(hidden.files.image.win)).toBe(false);
    expect(sessionFolder()).toEqual([]);
    expect(studio.events.readAfter(0).some((event) => event.workspaceId === live.workspaceId)).toBe(
      false,
    );
    await expectWhole(client, beside);
  });

  it('keeps a frame saved to a project out of the session whole through the end', async () => {
    const { studio, client } = await world.start();
    const beside = await realBeside(studio, client);
    const live = await client.anonymous.start();
    const [saved, dropped] = await generate(
      client,
      await sessionProject(client, live.projectId),
      [3, 4],
    );
    if (saved === undefined || dropped === undefined) {
      throw new Error('the stub made no frame');
    }

    await client.frames.move({ ids: [saved.id], projectId: beside.real.id });
    const moved = await client.frames.get({ id: saved.id });
    await preview(studio, moved);
    const previews = thumbs();
    await preview(studio, dropped);

    expect(await client.anonymous.end({ discard: true })).toEqual({ ended: true });

    expect(await client.frames.get({ id: saved.id })).toEqual(moved);
    expect(moved.projectId).toBe(beside.real.id);
    expect(existsSync(moved.files.image.win)).toBe(true);
    expect(existsSync(moved.files.sidecar.win)).toBe(true);
    expect(existsSync(dropped.files.image.win)).toBe(false);
    expect(thumbs()).toEqual(previews);
    expect(sessionFolder()).toEqual([]);
  });

  it('takes a local procedure’s job and frame with the session, and asks no engine for them', async () => {
    const { client } = await world.start();
    const live = await client.anonymous.start();
    // a picture on a near-white ground: a whiten of any other has nothing to do and is refused
    const white = await makeSampleImage({ format: 'png', seed: 255 });
    const imported = await client.frames.import({
      projectId: live.projectId,
      files: [new File([new Uint8Array(white)], 'white.png', { type: 'image/png' })],
    });
    const source = imported.items.find((item) => item.kind === 'added')?.frame;
    if (source === undefined) {
      throw new Error('the import added nothing');
    }
    const { turnId } = SubmitResultSchema.parse(
      await client.postprocess.run({ kind: 'whiten', frameId: source.id }),
    );
    await waitFor(async () => {
      const jobs = await onSide(client, 'session').jobs.list({ turnId });
      return jobs.length === 1 && jobs[0]?.state === 'done';
    }, 'the whiten to end');
    const [whitened] = (await client.frames.list({ turnId })).items;
    if (whitened === undefined) {
      throw new Error('the whiten made no frame');
    }

    expect(await client.anonymous.end({ discard: true })).toEqual({ ended: true });

    expect(await client.anonymous.status()).toEqual({ active: false, unsaved: 0 });
    expect(await onSide(client, 'session').jobs.list({ turnId })).toEqual([]);
    expect(await refusalOf(client.frames.get({ id: whitened.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(sessionFolder()).toEqual([]);
    expect(existsSync(join(world.dataDir, 'cache', 'pixel'))).toBe(false); // sealed from memory: no scratch file
  });

  it('purges at stop without asking', async () => {
    const { studio, client } = await world.start();
    const beside = await realBeside(studio, client);
    const live = await client.anonymous.start();
    await generate(client, await sessionProject(client, live.projectId), [1]);

    await world.stopAll();
    const db = new DatabaseSync(join(world.dataDir, 'studio.db'), { readOnly: true });
    try {
      expect(db.prepare("SELECT id FROM workspaces WHERE kind = 'anonymous'").all()).toEqual([]);
      expect(db.prepare('SELECT id FROM projects WHERE id = ?').all(live.projectId)).toEqual([]);
      expect(
        db.prepare('SELECT id FROM events WHERE workspace_id = ?').all(live.workspaceId),
      ).toEqual([]);
    } finally {
      db.close();
    }
    expect(sessionFolder()).toEqual([]);
    const { client: again } = await world.start();
    await expectWhole(again, beside);
  });

  it('purges at start what a crash left: the session’s rows and a folder under anonymous/', async () => {
    const { studio, client } = await world.start();
    const beside = await realBeside(studio, client);
    await world.stopAll();
    const leftover = 'wsp_cccccccccc';
    const root = join(world.dataDir, 'anonymous', leftover, 'frames');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'a.png'), 'a frame of the session');
    mkdirSync(join(world.dataDir, 'anonymous', 'wsp_dddddddddd'));
    const db = new DatabaseSync(join(world.dataDir, 'studio.db'));
    try {
      const at = '2026-10-29T12:00:00.000Z';
      db.prepare(
        "INSERT INTO workspaces (id, name, kind, position, created_at) VALUES (?, 'Сеанс', 'anonymous', 9, ?)",
      ).run(leftover, at);
      db.prepare(
        "INSERT INTO projects (id, slug, name, output_root, created_at, workspace_id) VALUES ('prj_cccccccccc', ?, 'Сеанс', ?, ?, ?)",
      ).run(ANONYMOUS_PROJECT_SLUG, root, at, leftover);
    } finally {
      db.close();
    }

    const { client: again } = await world.start();

    expect((await again.workspaces.list()).map((one) => one.kind)).toEqual(['normal']);
    expect((await again.projects.list()).map((one) => one.slug)).not.toContain(
      ANONYMOUS_PROJECT_SLUG,
    );
    expect(sessionFolder()).toEqual([]);
    await expectWhole(again, beside);
  });

  it('forgets at start what an older build’s session left of a job in the engine’s folders', async () => {
    const { client } = await world.start();
    // a session as an older build kept it in studio.db (the session now lives in memory and a crash leaves no row of it)
    const old = await client.workspaces.add({ name: 'Старий сеанс' });
    const project = await client.projects.add({
      slug: 'old-session',
      outputRoot: join(world.dataDir, 'projects', 'old-session'),
      workspaceId: old.id,
    });
    const [frame] = await generate(client, project, [1]);
    const jobId = frame?.jobId ?? 'job_0000000000';
    await world.stopAll();
    const db = new DatabaseSync(join(world.dataDir, 'studio.db'));
    try {
      db.prepare("UPDATE workspaces SET kind = 'anonymous' WHERE id = ?").run(old.id);
    } finally {
      db.close();
    }
    // the crash: the job's output is still in the engine's folder
    const output = join(world.dataDir, 'engine', 'output', 'onart');
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, `${jobId}_00001_.png`), 'a PNG whose metadata holds the prompt');

    await world.start();

    expect(readdirSync(output).filter((name) => name.startsWith(jobId))).toEqual([]);
    expect(sessionFolder()).toEqual([]);
  });
});

describe('what a live session asks of HTTP and of a stop', () => {
  it('answers the user’s loads of the session’s files and previews with no-store, a normal frame’s as before', async () => {
    const { studio, client } = await world.start();
    const { kept } = await realBeside(studio, client);
    const live = await client.anonymous.start();
    const [hidden] = await generate(client, await sessionProject(client, live.projectId), [1]);
    if (hidden === undefined) {
      throw new Error('the stub made no frame');
    }
    const cacheOf = async (path: string): Promise<string | null> => {
      const answer = await fetch(`${studio.url}${path}`, { headers: { [CLIENT_HEADER]: 'web' } });
      expect(answer.status).toBe(200);
      return answer.headers.get('cache-control');
    };

    expect(await cacheOf(`/files/${hidden.id}`)).toBe('no-store');
    expect(await cacheOf(`/files/${hidden.id}?w=256`)).toBe('no-store');
    expect(await cacheOf(`/files/${kept.id}`)).not.toBe('no-store');

    // a load that comes after the file went (the purge's project removal): its path and id stay out of studio.log
    rmSync(hidden.files.image.win);
    const gone = await fetch(`${studio.url}/files/${hidden.id}`, {
      headers: { [CLIENT_HEADER]: 'web' },
    });
    expect(gone.status).toBe(404);
    expect(readFileSync(studio.logFile, 'utf8')).not.toContain(hidden.id);
  });

  it('stops the studio at once while the session holds no frame, and the stop ends the session', async () => {
    const { studio, client } = await world.start();
    const launcher = clientFor(studio.url, { [CLIENT_HEADER]: 'launcher' });
    await client.anonymous.start();

    expect(await launcher.system.shutdown()).toMatchObject({ stopping: true });
    await world.stopAll();

    expect(sessionFolder()).toEqual([]);
  });

  it('refuses system.shutdown while the session holds a frame, and stops with force', async () => {
    const { studio, client } = await world.start();
    const launcher = clientFor(studio.url, { [CLIENT_HEADER]: 'launcher' });
    const live = await client.anonymous.start();
    await generate(client, await sessionProject(client, live.projectId), [1]);

    const refused = await refusalOf(launcher.system.shutdown());
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'anonymous' } });
    expect((await client.anonymous.status()).active).toBe(true);

    expect(await launcher.system.shutdown({ force: true })).toMatchObject({ stopping: true });
  });

  it('leaves the word anonymous-session free while the session lives: a project takes it, and the user’s list holds both', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });

    const added = await agent.projects.add({
      slug: 'anonymous-session',
      outputRoot: join(world.dataDir, 'projects', 'anonymous-session'),
    });

    expect(added.slug).toBe('anonymous-session');
    const slugs = (await client.projects.list()).map((one) => one.slug);
    expect(slugs).toContain('anonymous-session');
    expect(slugs).toContain((await sessionProject(client, live.projectId)).slug);
  });
});

describe('what the session keeps', () => {
  it('refuses a vote, a favourite and a trash on its frame, and purge deletes the frame at once, files and previews', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start();
    const [shot] = await generate(client, await sessionProject(client, live.projectId), [1]);
    if (shot === undefined) {
      throw new Error('the stub made no frame');
    }
    await preview(studio, shot);

    for (const call of [
      client.frames.vote({ ids: [shot.id], vote: 'like' }),
      client.frames.favorite({ ids: [shot.id], favorite: true }),
      client.frames.trash({ ids: [shot.id] }),
    ]) {
      expect(await refusalOf(call)).toMatchObject({
        code: 'CONFLICT',
        data: { reason: 'anonymous' },
      });
    }
    expect(await client.frames.get({ id: shot.id })).toMatchObject({ status: 'active' });

    expect(await client.frames.purge({ ids: [shot.id] })).toEqual({ purged: 1, ids: [shot.id] });
    expect(existsSync(shot.files.image.win)).toBe(false);
    expect(existsSync(shot.files.sidecar.win)).toBe(false);
    expect(thumbs()).toEqual([]);
    expect(await client.frames.get({ id: shot.id })).toMatchObject({ status: 'purged' });
  });
});

describe('deleting a session frame from the phone', () => {
  it('lets the phone purge frames of the active session, and refuses whole a purge that holds anything else', async () => {
    const { studio, client } = await world.start();
    const host = 'phone.tailnet.ts.net';
    await client.settings.set({ network: { allowedHosts: [host] } });
    const phone = phoneClient(studio.port, host, 'web');
    const beside = await realBeside(studio, client);
    await client.frames.trash({ ids: [beside.kept.id] });
    const live = await client.anonymous.start();
    const [first, second] = await generate(
      client,
      await sessionProject(client, live.projectId),
      [1, 2],
    );
    if (first === undefined || second === undefined) {
      throw new Error('the stub made two frames');
    }

    // a trashed frame of a normal workspace, alone or beside a session frame, and «the whole trash» stay on the PC
    for (const call of [
      phone.frames.purge({ ids: [beside.kept.id] }),
      phone.frames.purge({ ids: [first.id, beside.kept.id] }),
      phone.frames.purge({ all: true, workspaceId: MAIN_WORKSPACE_ID }),
    ]) {
      expect(await refusalOf(call)).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(existsSync(first.files.image.win)).toBe(true);
    expect(await client.frames.get({ id: beside.kept.id })).toMatchObject({ status: 'trashed' });

    expect(await phone.frames.purge({ ids: [first.id] })).toEqual({ purged: 1, ids: [first.id] });
    expect(existsSync(first.files.image.win)).toBe(false);
    expect(existsSync(second.files.image.win)).toBe(true);

    // an agent's client is asked for the user's word first (its door, not the phone's), and a frame of an ended session is no session frame
    const agent = phoneClient(studio.port, host);
    expect(await refusalOf(agent.frames.purge({ ids: [second.id] }))).toMatchObject({
      code: 'CONFIRM_NEEDED',
    });
    expect(await client.anonymous.end({ discard: true })).toEqual({ ended: true });
    expect(await refusalOf(phone.frames.purge({ ids: [second.id] }))).toMatchObject({
      code: 'FORBIDDEN',
    });
  });
});
