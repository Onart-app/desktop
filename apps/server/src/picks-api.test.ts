import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  PicksListResultSchema,
  SubmitResultSchema,
  TERMINAL_JOB_STATES,
  TurnListPageSchema,
  TurnsPostResultSchema,
} from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { RunningStudio, StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { ApiContract, Author, Frame, ProjectId } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-picks-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const engines: EngineSetupFactory = (context) => {
  const engineDir = join(context.dataDir, 'engine');
  return Promise.resolve({
    registry: makeEngineRegistry([
      {
        engine: makeFakeComfyEngine(engineDir),
        version: 'fake comfy',
        lock: 'lock.test',
        usesGpu: false,
      },
      { engine: makeStubEngine({ engineDir }), version: 'stub 1', lock: 'stub.1', usesGpu: false },
    ]),
    status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
  });
};

/** The `AppError` code of a failed call, undefined when it did not fail with one. */
interface World {
  readonly studio: RunningStudio;
  readonly client: Client;
  readonly projectId: ProjectId;
  /** Runs two seeds in a thread as `author` and waits for the frames, oldest first. */
  readonly generate: (
    thread: string,
    author: Author,
  ) => Promise<{ turnId: `trn_${string}`; frames: Frame[] }>;
}

const start = async (): Promise<World> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { engines, gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  const client: Client = clientFor(studio.url); // the window's client: the user's own votes and comments
  const [project] = await client.projects.list();
  if (project === undefined) {
    throw new Error('no sandbox project');
  }
  let runs = 0;
  const generate: World['generate'] = async (thread, author) => {
    runs += 1;
    const { id: threadId } = await client.threads.ensure({ projectId: project.id, slug: thread });
    const result = SubmitResultSchema.parse(
      await client.generate.submit({
        projectId: project.id,
        threadId,
        author,
        model: 'stub',
        mode: 'pattern',
        prompt: `a coin ${String(runs)}`,
        profile: 'sketch',
        aspect: '4:5',
        seeds: [1, 2],
      }),
    );
    for (let tries = 0; tries < 500; tries += 1) {
      const jobs = await client.jobs.list({ turnId: result.turnId });
      if (jobs.length === 2 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state))) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const { items } = await client.frames.list({ turnId: result.turnId });
    return { turnId: result.turnId, frames: items.reverse() };
  };
  return { studio, client, projectId: project.id, generate };
};

describe('frames.comment', () => {
  it('sets a trimmed comment, shows it on the frame everywhere and journals it', async () => {
    const { client, studio, projectId, generate } = await start();
    const {
      frames: [first],
    } = await generate('coins', 'user');
    if (first === undefined) {
      throw new Error('no frame');
    }

    const saved = await client.frames.comment({ id: first.id, comment: '  Warmer light \n' });

    expect(saved.comment).toBe('Warmer light');
    expect((await client.frames.get({ id: first.id })).comment).toBe('Warmer light');
    expect((await client.frames.list({ projectId })).items.map((item) => item.comment)).toContain(
      'Warmer light',
    );
    const picks = PicksListResultSchema.parse(await client.picks.list({ projectId }));
    expect(picks.changes).toMatchObject([
      { seq: 1, action: 'comment', comment: 'Warmer light', author: 'user' },
    ]);
    expect(picks.current).toMatchObject([{ id: first.id, comment: 'Warmer light' }]);
    const events = studio.events
      .readAfter(0)
      .filter((event) => event.type.startsWith('pick') || event.type === 'frame.updated');
    expect(events.map((event) => event.type)).toEqual(['pick.changed', 'frame.updated']);
    expect(events[0]?.data).toMatchObject({ seq: 1, action: 'comment', comment: 'Warmer light' });
  });
});

describe('the author of a vote and a comment', () => {
  it("is the calling agent's client when the call names none, and the name the call gives otherwise", async () => {
    const { client, studio, projectId, generate } = await start();
    const {
      frames: [first],
    } = await generate('coins', 'agent:claude');
    if (first === undefined) {
      throw new Error('no frame');
    }
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });

    await agent.frames.vote({ ids: [first.id], vote: 'like' });
    await agent.frames.comment({ id: first.id, comment: 'ok' });
    await agent.frames.vote({ ids: [first.id], vote: 'dislike', author: 'agent:fern' });
    await client.frames.vote({ ids: [first.id], vote: null });

    const picks = PicksListResultSchema.parse(await client.picks.list({ projectId }));
    expect(picks.changes.map((change) => [change.action, change.author])).toEqual([
      ['like', 'agent:cli'],
      ['comment', 'agent:cli'],
      ['dislike', 'agent:fern'],
      ['clear', 'user'],
    ]);
  });
});

describe('picks.list', () => {
  it('returns votes and comments of a project or a thread with both path forms, and pages by seq', async () => {
    const { client, projectId, generate } = await start();
    // the two seeds of one run are one card, which keeps its marks on its main: a and b are the mains of two runs
    const [a] = (await generate('coins', 'agent:claude')).frames;
    const [b] = (await generate('coins', 'agent:claude')).frames;
    const [c] = (await generate('hats', 'agent:claude')).frames;
    if (a === undefined || b === undefined || c === undefined) {
      throw new Error('no frames');
    }
    await client.frames.vote({ ids: [a.id], vote: 'like' });
    await client.frames.comment({ id: b.id, comment: 'closer' });
    await client.frames.vote({ ids: [c.id], vote: 'dislike', author: 'agent:fern' });
    await client.frames.vote({ ids: [a.id], vote: null });

    const all = PicksListResultSchema.parse(await client.picks.list({ projectId }));
    expect(all.changes.map((change) => [change.seq, change.action, change.author])).toEqual([
      [1, 'like', 'user'],
      [2, 'comment', 'user'],
      [3, 'dislike', 'agent:fern'],
      [4, 'clear', 'user'],
    ]);
    expect(all).toMatchObject({ lastSeq: 4, more: false });
    expect(all.current.map((one) => [one.id, one.vote]).sort()).toEqual(
      [
        [b.id, undefined],
        [c.id, 'dislike'],
      ].sort(),
    );
    expect(all.changes[0]?.frame.path).toEqual(a.files.image);
    expect(all.changes[0]?.frame.path.wsl).toMatch(/^\/mnt\//);

    const hatsOnly = await client.picks.list({ projectId, thread: 'hats' });
    expect(hatsOnly.changes.map((change) => change.frameId)).toEqual([c.id]);
    expect(hatsOnly.current.map((one) => one.id)).toEqual([c.id]);

    const page = await client.picks.list({ projectId, sinceSeq: 1, limit: 2 });
    expect(page).toMatchObject({ more: true, lastSeq: 3 });
    expect(page.changes.map((change) => change.seq)).toEqual([2, 3]);
    expect(await client.picks.list({ projectId, sinceSeq: 4 })).toMatchObject({
      lastSeq: 4,
      more: false,
      changes: [],
    });
  });
});

describe('turns.post and the notes in turns.list', () => {
  it("posts a note about the agent's newest turn, with the frames it names, shown in turns.list", async () => {
    const { client, studio, projectId, generate } = await start();
    await generate('coins', 'user');
    const run = await generate('coins', 'agent:claude');
    const [a] = run.frames;
    if (a === undefined) {
      throw new Error('no frame');
    }
    await client.frames.comment({ id: a.id, comment: 'good' });

    const posted = TurnsPostResultSchema.parse(
      await client.turns.post({
        projectId,
        thread: 'coins',
        author: 'agent:claude',
        message: 'Made two variants.\nThe first is warmer.',
        frameIds: [a.id],
      }),
    );

    expect(posted.turn).toMatchObject({ kind: 'note', aboutTurnId: run.turnId, frameIds: [a.id] });
    expect(posted.frames).toMatchObject([{ id: a.id, comment: 'good' }]);
    expect(
      studio.events
        .readAfter(0)
        .some((event) => event.type === 'turn.created' && event.data.id === posted.turn.id),
    ).toBe(true);

    const page = TurnListPageSchema.parse(await client.turns.list({ projectId }));
    const groups = page.items.flatMap((item) => ('turn' in item ? [item] : []));
    expect(groups).toHaveLength(2);
    expect(groups[0]?.turn.id).toBe(run.turnId);
    expect(groups[0]?.notes).toMatchObject([
      {
        id: posted.turn.id,
        author: 'agent:claude',
        message: 'Made two variants.\nThe first is warmer.',
        frames: [{ id: a.id, comment: 'good' }],
      },
    ]);
    expect(groups[1]?.notes).toEqual([]);
  });

  it('filters turns.list and frames.list by the side of the author', async () => {
    const { client, projectId, generate } = await start();
    const lead = await generate('coins', 'user');
    const agent = await generate('coins', 'agent:claude');
    await client.turns.post({ projectId, thread: 'coins', author: 'agent:claude', message: 'x' });

    const ids = async (author: 'user' | 'agent') =>
      (await client.turns.list({ projectId, author })).items.map((item) =>
        'turn' in item ? item.turn.id : item.kind === 'note' ? item.note.id : item.upload.id,
      );
    expect(await ids('user')).toEqual([lead.turnId]);
    expect(await ids('agent')).toEqual([agent.turnId]);
    expect(
      (await client.frames.list({ projectId, author: 'agent', versions: 'all' })).items.map(
        (item) => item.turnId,
      ),
    ).toEqual([agent.turnId, agent.turnId]);
    expect(
      (await client.frames.list({ projectId, author: 'user', versions: 'all' })).items.map(
        (item) => item.turnId,
      ),
    ).toEqual([lead.turnId, lead.turnId]);
  });
});
