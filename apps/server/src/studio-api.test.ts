import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  CLIENT_HEADER,
  DEFAULT_PROJECT_NAME,
  MAIN_WORKSPACE_ID,
  pathPairFromWindows,
  ProjectSchema,
  RPC_PREFIX,
} from '@onart/contracts';
import { isDefinedError, safe } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';

import { waitFor } from '@onart/contracts/testing';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { RunningStudio, StudioApp } from './create-app.ts';
import type { ApiContract } from '@onart/contracts';
import type { EventDraft } from '@onart/core';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client => studioClientFor(url, { [CLIENT_HEADER]: 'test' });

let dataDir: string;
const apps: StudioApp[] = [];

const startStudio = async (): Promise<{ app: StudioApp; studio: RunningStudio }> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  return { app, studio: await app.start() };
};

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-api-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const engine = (state: 'starting' | 'ready' | 'stopping' | 'stopped'): EventDraft => ({
  type: 'engine.status',
  data: { kind: 'comfy', state, model: null },
});

describe('projects', () => {
  it('has the sandbox from the first start and does not duplicate it on restart', async () => {
    const first = await startStudio();
    const sandboxRoot = join(dataDir, 'projects', 'sandbox');
    const before = await clientFor(first.studio.url).projects.list();

    expect(before).toEqual([
      expect.objectContaining({ slug: 'sandbox', outputRoot: pathPairFromWindows(sandboxRoot) }),
    ]);
    expect(statSync(sandboxRoot).isDirectory()).toBe(true);
    await first.app.stop();

    const second = await startStudio();
    expect(await clientFor(second.studio.url).projects.list()).toEqual(before);
  });

  it('gives a workspace that holds no project an empty «Колекція» at start', async () => {
    await (await startStudio()).app.stop();
    const db = new DatabaseSync(join(dataDir, 'studio.db'));
    try {
      db.prepare(
        "INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('wsp_eeeeeeeeee', 'Порожній', 'normal', 5, ?)",
      ).run('2026-10-29T12:00:00.000Z');
    } finally {
      db.close();
    }

    const listed = await clientFor((await startStudio()).studio.url).projects.list();

    expect(
      listed
        .filter((project) => project.workspaceId === 'wsp_eeeeeeeeee')
        .map((project) => project.name),
    ).toEqual([DEFAULT_PROJECT_NAME]);
  });

  it('adds a project through the API and lists it first: the newest project leads the recent ones', async () => {
    const client = clientFor((await startStudio()).studio.url);
    const outputRoot = join(dataDir, 'fern out');

    const added = await client.projects.add({ slug: 'fern', name: 'Fern', outputRoot });

    expect(ProjectSchema.parse(added)).toEqual(added);
    expect(added).toMatchObject({
      id: expect.stringMatching(/^prj_[0-9a-hjkmnp-tv-z]{10}$/) as unknown,
      slug: 'fern',
      name: 'Fern',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(outputRoot),
    });
    const listed = await client.projects.list();
    expect(listed.map((project) => project.slug)).toEqual(['fern', 'sandbox']);
    expect(listed[0]).toMatchObject({ ...added, activeAt: added.createdAt, frames: 0 });
  });
});

describe('events', () => {
  it('refuses a Last-Event-ID that is not an event id', async () => {
    const client = clientFor((await startStudio()).studio.url);

    const bad = await safe(client.events(undefined, { lastEventId: 'yesterday' }));
    expect(isDefinedError(bad.error) && bad.error.code).toBe('INVALID_INPUT');
  });

  it('sends the SSE id field and honours a raw Last-Event-ID header', async () => {
    const { studio } = await startStudio();
    studio.events.publish(engine('starting'));
    studio.events.publish(engine('ready'));
    const controller = new AbortController();

    const response = await fetch(`${studio.url}${RPC_PREFIX}/events`, {
      method: 'POST',
      headers: {
        [CLIENT_HEADER]: 'test',
        'content-type': 'application/json',
        'last-event-id': '1',
      },
      body: '{}',
      signal: controller.signal,
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body?.getReader();
    let text = '';
    while (reader !== undefined && !text.includes('\n\n')) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      text += new TextDecoder().decode(chunk.value as Uint8Array);
    }
    controller.abort();

    expect(text).toMatch(/^id: 2$/m);
    expect(text).not.toMatch(/^id: 1$/m);
  });

  it('unsubscribes when a raw client drops the connection while idle', async () => {
    const { studio } = await startStudio();
    const own = studio.events.subscriberCount();
    const controller = new AbortController();
    const response = await fetch(`${studio.url}${RPC_PREFIX}/events`, {
      method: 'POST',
      headers: {
        [CLIENT_HEADER]: 'test',
        'content-type': 'application/json',
        'last-event-id': '0',
      },
      body: '{}',
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    await waitFor(() => studio.events.subscriberCount() === own + 1, 'the new subscriber to join', {
      limitMs: 3000,
    });

    controller.abort();

    await waitFor(() => studio.events.subscriberCount() === own, 'the subscriber to leave', {
      limitMs: 3000,
    });
  });

  it('ends open streams when the studio stops', async () => {
    const { app, studio } = await startStudio();
    const stream = await clientFor(studio.url).events();
    const next = stream.next();

    const started = performance.now();
    await app.stop();
    expect((await next).done).toBe(true);
    // Ended by the stop, not cut by the 2 s grace timer.
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
