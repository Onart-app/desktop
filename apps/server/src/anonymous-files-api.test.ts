/**
 * The anonymous session's files over a real studio on port 0: a picture imported or generated in
 * the session is one sealed container on disk that no viewer opens, it is opened per request in memory for the user, and
 * the keep hands a project the picture's own bytes. What each rule decides (the container, the refusals) is core's and
 * infra's tests.
 */
import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { makeSampleImage } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { waitFor } from '@onart/contracts/testing';
import { useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { generateIn, SESSION_MARKER } from './testing/session-jobs.ts';
import { clientFor, onSide } from './testing/studio-world.ts';

import type { Client } from './testing/studio-world.ts';
import type { RunningStudio } from './create-app.ts';
import type { ProjectId } from '@onart/contracts';

const world = useProjectsWorld();

/** Every file under `folder`, by its path. */
const filesUnder = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
    : [];

/** The files under the test's folder (the data dir and the stub engine's) that hold `needle`, or whose name does. */
const readableWith = (needle: Buffer): string[] =>
  filesUnder(world.base).filter(
    (path) => path.includes(needle.toString('utf8')) || readFileSync(path).includes(needle),
  );

/** A stretch of the middle of a picture's bytes: it is in a file only when the picture is stored plain. */
const slice = (bytes: Uint8Array): Buffer => Buffer.from(bytes.subarray(40, 88));

const get = (studio: RunningStudio, path: string): Promise<Response> =>
  fetch(`${studio.url}${path}`, { headers: { [CLIENT_HEADER]: 'web' } });

const upload = async (client: Client, projectId: ProjectId, bytes: Uint8Array, name: string) => {
  const result = await client.frames.import({
    projectId,
    files: [new File([new Uint8Array(bytes)], name, { type: 'image/png' })],
  });
  const added = result.items.find((item) => item.kind === 'added');
  if (added?.kind !== 'added') {
    throw new Error('the import added nothing');
  }
  return added.frame;
};

describe('the pictures of the anonymous session on disk', () => {
  it('lie as sealed containers only: no byte, name or prompt of an imported or a generated one is readable, and the user is served each whole', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const photo = await makeSampleImage({ format: 'png', width: 96, height: 64, seed: 11 });
    const imported = await upload(client, session.projectId, photo, `${SESSION_MARKER}.png`);
    const job = await generateIn(client, session, `a coin, ${SESSION_MARKER}`);
    const generated = job?.frameId ?? 'frm_0000000000';

    const original = await get(studio, `/files/${imported.id}`);
    const made = await get(studio, `/files/${generated}`);
    const preview = await get(studio, `/files/${imported.id}?w=256`);

    expect(Buffer.from(await original.arrayBuffer()).equals(photo)).toBe(true);
    const madeBytes = Buffer.from(await made.arrayBuffer());
    expect(madeBytes.subarray(1, 4).toString('latin1')).toBe('PNG');
    const previewBytes = Buffer.from(await preview.arrayBuffer());
    expect(previewBytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    for (const answer of [original, made, preview]) {
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
    const sealed = filesUnder(join(world.dataDir, 'anonymous', session.workspaceId));
    expect(sealed.length).toBeGreaterThanOrEqual(3);
    for (const path of sealed) {
      const head = readFileSync(path).subarray(0, 8);
      expect(head.subarray(1, 4).toString('latin1'), path).not.toBe('PNG');
      expect(head.subarray(0, 4).toString('latin1'), path).not.toBe('RIFF');
    }
    for (const needle of [
      Buffer.from(SESSION_MARKER),
      slice(photo),
      slice(madeBytes),
      slice(previewBytes),
    ]) {
      expect(readableWith(needle), needle.toString('latin1')).toEqual([]);
    }
  });

  it('leave the session in plaintext only through the export doors — a copy in a format and a download — made in memory, no-store, with no file written', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const photo = await makeSampleImage({ format: 'png', width: 96, height: 64, seed: 13 });
    const imported = await upload(client, session.projectId, photo, 'door.png');
    const filesBefore = filesUnder(world.base).length;

    const copy = await get(studio, `/files/${imported.id}?format=png`);
    const jpeg = await get(studio, `/files/${imported.id}?format=jpeg`);
    const saved = await get(studio, `/files/${imported.id}?download=1`);
    const savedAs = await get(studio, `/files/${imported.id}?format=webp&download=1`);

    expect(Buffer.from(await copy.arrayBuffer()).equals(photo)).toBe(true);
    expect(
      Buffer.from(await jpeg.arrayBuffer())
        .subarray(0, 2)
        .toString('hex'),
    ).toBe('ffd8');
    expect(Buffer.from(await saved.arrayBuffer()).equals(photo)).toBe(true);
    expect(
      Buffer.from(await savedAs.arrayBuffer())
        .subarray(8, 12)
        .toString('latin1'),
    ).toBe('WEBP');
    for (const answer of [copy, jpeg, saved, savedAs]) {
      expect(answer.status).toBe(200);
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
    expect(saved.headers.get('content-disposition')).toContain('attachment');
    expect(filesUnder(world.base).length).toBe(filesBefore);
  });

  it('are the source of a post-process too, from the opened picture, and its child is sealed in turn', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const made = await generateIn(client, session, 'a coin');
    const source = made?.frameId ?? 'frm_0000000000';

    const { turnId } = SubmitResultSchema.parse(
      await client.postprocess.run({ kind: 'upscale-2048', frameId: source }),
    );
    await waitFor(async () => {
      const jobs = await onSide(client, 'session').jobs.list({ turnId });
      return jobs.length === 1 && jobs.every((one) => TERMINAL_JOB_STATES.includes(one.state));
    }, 'the post-process to end');

    const [child] = (await client.frames.list({ turnId })).items;
    expect(child).toMatchObject({ parentId: source, status: 'active' });
    expect(child?.files.image.win).toBe(child?.files.sidecar.win);
    const bytes = Buffer.from(await (await get(studio, `/files/${child?.id ?? ''}`)).arrayBuffer());
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(readableWith(slice(bytes))).toEqual([]);
  });

  it('go as the picture’s own bytes into a project the frame is kept in, and the session’s container with them', async () => {
    const { client } = await world.start();
    const session = await client.anonymous.start();
    const real = await client.projects.add({
      slug: 'real',
      outputRoot: join(world.dataDir, 'projects', 'real'),
    });
    const photo = await makeSampleImage({ format: 'png', width: 96, height: 64, seed: 12 });
    const imported = await upload(client, session.projectId, photo, 'keep.png');
    const container = imported.files.image.win;

    await client.frames.move({ ids: [imported.id], projectId: real.id });

    const kept = await client.frames.get({ id: imported.id });
    expect(kept.projectId).toBe(real.id);
    expect(readFileSync(kept.files.image.win).equals(photo)).toBe(true);
    expect(existsSync(kept.files.sidecar.win)).toBe(true);
    expect(existsSync(container)).toBe(false);
    // the look at the folder sees plain bytes where there are some: only the kept frame's file holds them
    expect(readableWith(slice(photo))).toEqual([kept.files.image.win]);
  });

  it('are handed to an OS drag as a plain file under the session’s drag folder alone, reused by a repeated drag, gone with the session, and never to an agent', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const made = await generateIn(client, session, `a coin, ${SESSION_MARKER}`);
    const id = made?.frameId ?? 'frm_0000000000';
    const bytes = Buffer.from(await (await get(studio, `/files/${id}`)).arrayBuffer());
    const dragFolder = join(world.dataDir, 'anonymous', session.workspaceId, 'drag');

    const { path } = await client.frames.dragFile({ id });
    const again = await client.frames.dragFile({ id });

    expect(path.win.startsWith(`${dragFolder}\\`)).toBe(true);
    expect(path.win.slice(dragFolder.length + 1)).toMatch(/^main_.+_sketch_s1\.png$/u);
    expect(again.path).toEqual(path);
    expect(readFileSync(path.win).equals(bytes)).toBe(true);
    expect(readableWith(slice(bytes))).toEqual([path.win]);
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    expect((await refusalOf(agent.frames.dragFile({ id }))).code).toBe('FORBIDDEN');

    await client.anonymous.end({ discard: true });

    expect(existsSync(path.win)).toBe(false);
    expect(readableWith(slice(bytes))).toEqual([]);
  });
});

describe('the picture route of an asset of the anonymous session', () => {
  it('opens a sealed uploaded picture for the session’s own window, never stores it plain, and refuses an agent’s client and a bare request', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const photo = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 21 });
    const asset = await client.assets.upload({
      projectId: session.projectId,
      file: new File([new Uint8Array(photo)], `${SESSION_MARKER}.png`, { type: 'image/png' }),
    });

    const own = await get(studio, `/assets/${asset.id}`);
    const sameOrigin = await fetch(`${studio.url}/assets/${asset.id}`, {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    const agent = await fetch(`${studio.url}/assets/${asset.id}`, {
      headers: { [CLIENT_HEADER]: 'cli' },
    });
    const bare = await fetch(`${studio.url}/assets/${asset.id}`);

    expect(own.status).toBe(200);
    expect(Buffer.from(await own.arrayBuffer()).equals(photo)).toBe(true);
    expect(own.headers.get('cache-control')).toBe('no-store');
    expect(own.headers.get('content-type')).toBe('image/png');
    expect(sameOrigin.status).toBe(200);
    expect(agent.status).toBe(404);
    expect(bare.status).toBe(404);
    expect(readableWith(slice(photo))).toEqual([]);

    unlinkSync(asset.path.win);
    const gone = await get(studio, `/assets/${asset.id}`);
    expect(gone.status).toBe(404);
    expect(gone.headers.get('cache-control')).toBe('no-store');
    expect(await gone.text()).not.toContain(asset.sha256);
  });

  it('answers an agent’s and a bare request for a session frame, asset or job preview as one for an id that never existed', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const job = await generateIn(client, session, `a coin, ${SESSION_MARKER}`);
    const asset = await client.assets.upload({
      projectId: session.projectId,
      file: new File(
        [new Uint8Array(await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 22 }))],
        'a.png',
        {
          type: 'image/png',
        },
      ),
    });
    /** The answer of `path` to `headers`, the id in it written as `<id>`. */
    const answerOf = async (path: string, id: string, headers: Record<string, string>) => {
      const answer = await fetch(`${studio.url}${path}`, { headers });
      return `${String(answer.status)} ${(await answer.text()).replaceAll(id, '<id>')}`;
    };

    for (const [route, named, unknown] of [
      ['/files/', job?.frameId ?? '', 'frm_zzzzzzzzzz'],
      ['/assets/', asset.id, 'ast_zzzzzzzzzz'],
      ['/jobs/', `${job?.id ?? ''}/preview`, 'job_zzzzzzzzzz/preview'],
    ] as const) {
      for (const headers of [{ [CLIENT_HEADER]: 'cli' }, {}]) {
        const [id, twin] = [named, unknown].map((one) => one.split('/')[0] ?? '');
        expect(await answerOf(`${route}${named}`, id ?? '', headers), route).toBe(
          await answerOf(`${route}${unknown}`, twin ?? '', headers),
        );
      }
    }
  });
});
