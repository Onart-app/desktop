/**
 * The support report written while a frame waits for room: it holds the studio's last memory reading and the room the frame's gate
 * judged, takes no new reading of the card and loads nothing, and carries neither the frame's prompt nor a path of the data folder.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ReportFileSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { openArchive } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { memoryRig } from './testing/memory-rig.ts';
import { clientFor, sandboxThread } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';

let base: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-report-room-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const PROMPT = 'a lighthouse made of purple glass';
/** The free VRAM the card reads once the model is held: less than a frame's working room. */
const SHORT_MB = 1;

/** A studio over the stub engine on a card too small for a frame's working room, with one frame submitted that waits. */
const waitingStudio = async () => {
  const dataDir = join(base, 'data');
  mkdirSync(dataDir, { recursive: true });
  const { card, gpu, engines } = memoryRig();
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { engines, gpu });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url);
  const { project, thread } = await sandboxThread(client, 'room');
  // the model's parts are held, so the gate judges the working room beside them: the card is left short of it
  await client.memory.load({ targets: [{ model: 'stub' }], to: 'vram' });
  await waitFor(
    async () =>
      (await client.memory.status({ models: ['stub'] })).parts.some(
        (part) => part.role === 'diffusion' && part.state === 'loaded',
      ),
    'the stub model to load',
  );
  card.freeMb = SHORT_MB;
  await client.generate.submit({
    projectId: project.id,
    threadId: thread.id,
    model: 'stub',
    mode: 'pattern',
    prompt: PROMPT,
    seeds: [1],
  });
  await waitFor(async () => (await client.queue.status()).waitingGpu === 1, 'the frame to wait');
  return { client, dataDir };
};

/** The report the studio writes into its own folder, read from its zip. */
const reportOf = async (client: Awaited<ReturnType<typeof waitingStudio>>['client']) => {
  const folder = join(base, 'out');
  await client.report.export({ folder });
  await waitFor(async () => (await client.report.status()).state !== 'running', 'the report ends');
  expect((await client.report.status()).state).toBe('done');
  const archive = await openArchive(join(folder, readdirSync(folder)[0] ?? ''));
  const text = (await archive.bytes('report.json')).toString('utf8');
  return { text, report: ReportFileSchema.parse(JSON.parse(text)) };
};

describe('the support report while a frame waits for room', () => {
  it('holds the memory reading and the room the waiting frame was judged by, and loads nothing', async () => {
    const { client } = await waitingStudio();
    const before = (await client.memory.status({})).parts.map((part) => part.state);

    const { report } = await reportOf(client);

    expect(report.version).toBe(1);
    expect(report.memory?.gpu?.totalMb).toBeGreaterThan(0);
    const waiting = report.jobs.filter((job) => job.state === 'waiting_gpu');
    expect(waiting).toHaveLength(1);
    const room = waiting[0]?.room;
    expect(room?.needMb).toBeGreaterThan(room?.freeMb ?? 0);
    expect(room?.freeMb).toBeLessThanOrEqual(SHORT_MB);
    // writing the report moved no part and let no frame through
    expect((await client.memory.status({})).parts.map((part) => part.state)).toEqual(before);
    expect((await client.queue.status()).waitingGpu).toBe(1);
  });

  it('holds no prompt text, no key and no path of the data folder in the reading or the rooms', async () => {
    const { client, dataDir } = await waitingStudio();

    const { text, report } = await reportOf(client);

    expect(report.memory).not.toBeNull();
    expect(text).not.toContain(PROMPT);
    expect(text).not.toContain(dataDir);
    const parts = report.memory?.parts ?? [];
    for (const part of parts) {
      expect(Object.keys(part)).not.toContain('file');
      expect(Object.keys(part)).not.toContain('key');
    }
  });
});
