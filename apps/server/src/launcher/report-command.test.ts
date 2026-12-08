/**
 * The launcher's `report`, which `onart report` and the tray run: with no studio up, it writes the support report of a data folder
 * from its files and its database opened read-only.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openStudioDatabase, STUDIO_DATABASE_FILE, systemClock } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runtimeLayout } from '../runtime-layout.ts';
import { reportCommand } from './report-command.ts';

const probes = {
  hardware: () => Promise.resolve(null),
  llamaBuild: () => Promise.resolve(8000),
};

let base: string;
beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  base = mkdtempSync(join(tmpdir(), 'launcher-report-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

describe('the launcher’s report', () => {
  it('writes the zip with the studio closed and answers its path and list', async () => {
    const dataDir = join(base, 'data');
    const engine = join(base, 'engines', 'comfy');
    mkdirSync(join(dataDir, 'logs'), { recursive: true });
    mkdirSync(engine, { recursive: true });
    writeFileSync(join(dataDir, 'logs', 'studio.log'), '{"level":30,"msg":"started"}\n');
    writeFileSync(
      join(engine, 'install.json'),
      JSON.stringify({
        comfyui: { tag: 'v0.44.2', commit: 'abc123' },
        torch: { python: '3.12.13' },
      }),
    );
    openStudioDatabase({ file: join(dataDir, STUDIO_DATABASE_FILE), clock: systemClock }).close();
    const layout = {
      ...runtimeLayout(),
      engineHome: () => engine,
      enginesDir: () => join(base, 'engines'),
    };
    const out = join(base, 'out');

    const written = await reportCommand({ dataDir }, layout, out, probes);

    expect(readdirSync(out)).toEqual([written.file.win.split('\\').at(-1)]);
    expect(written.logs.map((log) => log.family)).toEqual(['studio']);
    expect(written.versions).toMatchObject({
      comfyui: { tag: 'v0.44.2', commit: 'abc123' },
      python: '3.12.13',
      llama: 8000,
    });
    expect(written.jobs).toEqual({ count: 0, failed: 0, days: 7 });
  });

  it.each([
    ['no config.json', undefined],
    ['a broken config.json', '{ "llm": '],
  ])('writes the report over %s and says the file was not read', async (_name, config) => {
    const dataDir = join(base, 'data');
    const token = 'tok-9f3c1a7e5b2d4c68a0e1f7d3b5c92a41';
    mkdirSync(join(dataDir, 'logs'), { recursive: true });
    mkdirSync(join(dataDir, 'shell', 'agent'), { recursive: true });
    writeFileSync(join(dataDir, 'shell', 'agent', 'token'), token);
    writeFileSync(join(dataDir, 'logs', 'studio.log'), `{"level":30,"msg":"auth ${token}"}\n`);
    if (config !== undefined) writeFileSync(join(dataDir, 'config.json'), config);
    const layout = {
      ...runtimeLayout(),
      engineHome: () => join(base, 'engines', 'comfy'),
      enginesDir: () => join(base, 'engines'),
    };
    const out = join(base, 'out');

    const written = await reportCommand({ dataDir }, layout, out, probes);

    const bytes = readFileSync(join(out, readdirSync(out)[0] ?? '')).toString('latin1');
    expect(written.logs.map((log) => log.family)).toEqual(['studio']);
    expect(bytes).toContain('"config": "unreadable"');
    expect(bytes).toContain('[key]');
    expect(bytes).not.toContain(token);
  });
});
