import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DATA_FOLDER_LAYOUTS, lookAt } from '@onart/contracts/testing';

import { nodeDataFolderRead } from './data-folder-look.ts';
import { dataDirOf } from './logs-command.ts';
import { gen, REFUSING_URL } from './testing/fake-studio.ts';

import type { CliEnvironment } from './environment.ts';
import type { RunLauncher } from './launcher-process.ts';
import type { DataFolderReadPort } from '@onart/contracts/light';

/** An installed CLI's environment over `look`, with nothing of the repo. */
const installed = (folder: string, look: DataFolderReadPort): CliEnvironment => ({
  env: {},
  cwd: 'E:\\MyStudio',
  stdout: () => undefined,
  stderr: () => undefined,
  install: { folder, look },
});

/** A launcher that records its runs and answers an empty report. */
const fakeLauncher = () => {
  const calls: (readonly string[])[] = [];
  const launcher: RunLauncher = (args) => {
    calls.push(args);
    return Promise.resolve({ exitCode: 0, stdout: '{}\n', stderr: '' });
  };
  return { calls, launcher };
};

describe('an installed onart finds the data folder', () => {
  it('picks, for each layout of the shared table, the folder the shell picks, and refuses with the shell’s reason where the shell shows its box', () => {
    for (const layout of DATA_FOLDER_LAYOUTS) {
      const io = installed(layout.install, lookAt(layout));
      if (layout.expect.kind === 'ready') {
        expect(dataDirOf(io, undefined), layout.name).toBe(layout.expect.dataDir);
      } else {
        expect(() => dataDirOf(io, undefined), layout.name).toThrow(
          layout.expect.problem.kind === 'missing' ? layout.expect.problem.folder : '',
        );
      }
    }
  });

  it('reports the Onart folder’s data over a real install layout, makes nothing and writes no pointer', async () => {
    const root = mkdtempSync(join(tmpdir(), 'cli-install-'));
    try {
      const program = join(root, 'Onart', 'app');
      const data = join(root, 'Onart', 'data');
      mkdirSync(join(program, 'resources', 'server'), { recursive: true });
      mkdirSync(data);
      writeFileSync(join(data, 'studio.db'), 'db');
      const before = readdirSync(root, { recursive: true }).sort();
      const { calls, launcher } = fakeLauncher();
      const run = await gen(['report'], {}, launcher, {
        install: { folder: program, look: nodeDataFolderRead() },
      });
      expect(run.exitCode).toBe(0);
      expect(calls).toEqual([['report', '--data-dir', data]]);
      expect(readdirSync(root, { recursive: true }).sort()).toEqual(before);
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});

describe('an installed onart with a pointer or a typed folder', () => {
  const missing = DATA_FOLDER_LAYOUTS.find((layout) => layout.expect.kind === 'problem');
  if (missing === undefined) throw new Error('the table has no layout with a missing folder');
  const install = (): NonNullable<CliEnvironment['install']> => ({
    folder: missing.install,
    look: lookAt(missing),
  });

  it('refuses a pointer that names a missing folder, for report and for logs, before any run', async () => {
    const { calls, launcher } = fakeLauncher();
    const report = await gen(['report'], {}, launcher, { install: install() });
    expect(calls).toEqual([]);
    expect(report).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
    expect(JSON.stringify(report.json)).toContain('F:\\\\Studio\\\\data');
    const logs = await gen(['logs', 'back'], {}, launcher, { install: install() });
    expect(logs).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
  });

  it('lets --data-dir win and keeps the refusal under ONART_URL', async () => {
    const { calls, launcher } = fakeLauncher();
    await gen(['report', '--data-dir', 'E:\\typed'], {}, launcher, { install: install() });
    expect(calls).toEqual([['report', '--data-dir', 'E:\\typed']]);
    const refused = await gen(['report'], { ONART_URL: REFUSING_URL }, launcher, {
      install: install(),
    });
    expect(refused).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
    expect(calls).toHaveLength(1);
  });
});
