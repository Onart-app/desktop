/**
 * The `report` group on a studio started on port 0 with its own data dir: the PC's export writes one zip into the folder it names
 * while a gallery export runs beside it, and another device with the settings right gets its file once as a download.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPORT_DOWNLOAD_PATH } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeSampleImage } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { phoneClient, phoneFetch } from './testing/phone-client.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { Client } from './testing/studio-world.ts';
import type { ReportStatus } from '@onart/contracts';

let base: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'server-report-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const TAILNET = 'pc.tailnet.ts.net';

/** A studio on its own data dir that another device reaches by `TAILNET`. */
const start = async () => {
  const dataDir = join(base, 'data');
  const gallery = join(base, 'gallery');
  mkdirSync(gallery, { recursive: true });
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({
      llm: { source: 'external' },
      paths: { gallery },
    }),
  );
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return { studio, client: clientFor(studio.url), dataDir };
};

/** Waits for the report to end and answers how. */
const ended = async (client: Client): Promise<ReportStatus> => {
  await waitFor(async () => (await client.report.status()).state !== 'running', 'the report ends');
  return client.report.status();
};

describe('the support report', () => {
  it('writes one zip into the folder the PC names, beside a gallery export that runs', async () => {
    const { client } = await start();
    const workspace = await client.workspaces.add({ name: 'Big' });
    const project = await client.projects.add({ slug: 'many', workspaceId: workspace.id });
    const png = await makeSampleImage({ format: 'png', width: 512, height: 512, seed: 3 });
    await client.frames.import({
      projectId: project.id,
      files: Array.from(
        { length: 8 },
        (_, index) =>
          new File([new Uint8Array(png)], `${String(index)}.png`, { type: 'image/png' }),
      ),
    });
    const moved = join(base, 'moved');
    const folder = join(base, 'reports');

    const gallery = await client.transfer.exportGallery({ folder: moved });
    const started = await client.report.export({ folder });
    expect(gallery.state).toBe('running');
    expect(started.state).toBe('running');

    const done = await ended(client);
    expect(done).toMatchObject({ state: 'done', download: null });
    const files = readdirSync(folder);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^Onart-report-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/);
    expect(done.state === 'done' && done.file.win).toBe(join(folder, files[0] ?? ''));
    await waitFor(
      async () => (await client.transfer.status()).state !== 'running',
      'the export ends',
    );
    expect((await client.transfer.status()).state).toBe('done');
  });

  it('gives another device with the settings right its file as a download, as often as it asks in its life', async () => {
    const { studio, client } = await start();
    const phone = phoneClient(studio.port, TAILNET);
    const fetchAsPhone = phoneFetch(studio.port, TAILNET);
    const download = (id: string) =>
      fetchAsPhone(new Request(`http://${TAILNET}${REPORT_DOWNLOAD_PATH}/${id}`));

    await client.settings.set({ network: { allowedHosts: [TAILNET] } });
    expect((await refusalOf(phone.report.export({}))).code).toBe('FORBIDDEN');
    await client.settings.set({ remote: { rights: { settings: true } } });
    expect((await refusalOf(phone.report.export({ folder: join(base, 'phone') }))).code).toBe(
      'FORBIDDEN',
    );

    await phone.report.export({});
    const done = await ended(client);
    if (done.state !== 'done' || done.download === null) {
      throw new Error(`no download: ${done.state}`);
    }
    const answer = await download(done.download);
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-disposition')).toMatch(
      /^attachment; filename="Onart-report-.+\.zip"$/,
    );
    const bytes = Buffer.from(await answer.arrayBuffer());
    expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
    // a read consumes nothing: the same id gives the same file again
    const again = await download(done.download);
    expect(again.status).toBe(200);
    expect(Buffer.from(await again.arrayBuffer())).toEqual(bytes);
    expect((await download('no-such-report')).status).toBe(404);
  });
});
