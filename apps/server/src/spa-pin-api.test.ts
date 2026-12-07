import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';

import type { RunningStudio, StudioApp } from './create-app.ts';

let dataDir: string;
let webDist: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-spa-pin-'));
  webDist = join(dataDir, 'web-dist');
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A build the way `vite build` lays it out: `index.html`, one hashed script it names and `build.json`. */
const writeBuild = (stamp: string): void => {
  mkdirSync(join(webDist, 'assets'), { recursive: true });
  writeFileSync(
    join(webDist, 'index.html'),
    `<!doctype html><title>build ${stamp}</title><script type="module" src="/app/assets/index-${stamp}.js"></script></html>`,
  );
  writeFileSync(join(webDist, 'assets', `index-${stamp}.js`), `console.log('${stamp}')`);
  writeFileSync(join(webDist, 'build.json'), JSON.stringify({ stamp }));
};

const startStudio = async (): Promise<RunningStudio> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu, webDist });
  apps.push(app);
  return app.start();
};

const get = async (
  studio: RunningStudio,
  path: string,
): Promise<{ status: number; body: string }> => {
  const response = await fetch(`${studio.url}${path}`);
  return { status: response.status, body: await response.text() };
};

/** The page of {@link writeBuild} as a build that is still being written leaves it: cut off before its document closes. */
const cutOffIndex = (stamp: string): void => {
  writeFileSync(
    join(webDist, 'index.html'),
    `<!doctype html><title>build ${stamp}</title><script type="module" src="/app/assets/index-${stamp}.js">`,
  );
};

describe('the SPA a server started with', () => {
  it('stays the one served and named in /health after a newer build is written to disk', async () => {
    writeBuild('old');
    const studio = await startStudio();

    writeBuild('new');
    rmSync(join(webDist, 'assets', 'index-old.js'));

    expect((await get(studio, '/app/')).body).toContain('build old');
    expect(await get(studio, '/app/assets/index-old.js')).toEqual({
      status: 200,
      body: "console.log('old')",
    });
    expect((await get(studio, '/app/assets/index-new.js')).status).toBe(404);
    const health = (await (await fetch(`${studio.url}/health`)).json()) as { web?: string };
    expect(health.web).toBe('old');
  });

  it('pins the first complete build when none was there at the start', async () => {
    const studio = await startStudio();
    expect((await get(studio, '/app/')).status).toBe(503);

    writeBuild('first');
    expect((await get(studio, '/app/')).body).toContain('build first');
    writeBuild('second');
    expect((await get(studio, '/app/')).body).toContain('build first');
  });

  it('pins nothing of a build cut off while it is written, and the whole build that follows', async () => {
    writeBuild('cut');
    cutOffIndex('cut');
    const studio = await startStudio();
    expect((await get(studio, '/app/')).status).toBe(503);

    rmSync(join(webDist, 'build.json'));
    writeBuild('whole');
    cutOffIndex('whole');
    writeFileSync(join(webDist, 'build.json'), '{"sta');
    expect((await get(studio, '/app/')).status).toBe(503);

    writeBuild('whole');
    expect((await get(studio, '/app/')).body).toContain('build whole');
    const health = (await (await fetch(`${studio.url}/health`)).json()) as { web?: string };
    expect(health.web).toBe('whole');
  });
});
