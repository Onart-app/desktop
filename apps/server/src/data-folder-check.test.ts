/**
 * `settings.dataFolderCheck` on temp folders: every verdict of the judge, in the order
 * the user meets them. Pure judge, no studio: the machine facts (system drive, which drives exist,
 * which processes live) are injected; the folders and `studio.db` files are real.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { openStudioDatabase } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { makeDataFolderCheck } from './data-folder-check.ts';
import { runtimeLayout } from './runtime-layout.ts';

import type { DataFolderCheckDeps } from './data-folder-check.ts';
import type { PathsConfig } from './config.ts';
import type { DataFolderVerdict } from '@onart/contracts';

let base: string;
let dataDir: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'data-folder-check-'));
  dataDir = join(base, 'data');
  mkdirSync(dataDir);
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** The engine home of the fake studio: beside the test folder, so the data folder can be judged alone. */
const engineHome = (): string => `${base}-engine`;

/** A judge over a studio whose data folder is `dataDir`; the machine is this one unless `deps` says otherwise. */
const judgeWith = async (paths: PathsConfig = {}, deps: Partial<DataFolderCheckDeps> = {}) => {
  const layout = runtimeLayout();
  const config = {
    ...(await loadConfig({ dataDir, modelsHome: layout.modelsHome(dataDir) }, layout)),
    paths,
  };
  const check = makeDataFolderCheck({
    config: () => config,
    engineHome: () => engineHome(),
    layout,
    sessionLive: () => false,
    ...deps,
  });
  return async (path: string, lead = true, root = false): Promise<DataFolderVerdict> =>
    check({ path, root }, lead);
};

/** The refusal of `verdict`, failing the test when the folder was accepted. */
const refusal = (verdict: DataFolderVerdict) => {
  if (verdict.ok) throw new Error(`expected a refusal, got ${JSON.stringify(verdict)}`);
  return verdict;
};

/** An Onart data folder at `folder`: a migrated `studio.db` with `projects` projects and `frames` frames. */
const onartFolder = (folder: string, projects: number, frames: number): void => {
  mkdirSync(folder, { recursive: true });
  const studio = openStudioDatabase({
    file: join(folder, 'studio.db'),
    clock: { now: () => new Date('2026-10-18T10:00:00.000Z') },
    migrationsDir: runtimeLayout().migrationsDir,
  });
  for (let index = 0; index < projects; index += 1) {
    studio.db
      .prepare(
        "INSERT INTO projects (id, slug, name, output_root, default_model, created_at, workspace_id) VALUES (?, ?, ?, ?, NULL, ?, 'wsp_0000000000')",
      )
      .run(`prj_${String(index).padStart(10, '0')}`, `p${String(index)}`, 'P', 'E:\\x', 'now');
  }
  studio.db.exec('PRAGMA foreign_keys = OFF');
  for (let index = 0; index < frames; index += 1) {
    studio.db
      .prepare(
        "INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at) VALUES (?, 'k', 'prj_0000000000', 'thr', 'trn', 'job', 'active', ?, '{}', 'now')",
      )
      .run(`frm_${String(index).padStart(10, '0')}`, `f${String(index)}`);
  }
  studio.close();
};

describe('where the folder is', () => {
  it('refuses anything that is not a path on a drive of this PC as not-local', async () => {
    const judge = await judgeWith();
    for (const typed of [
      'Art\\Onart',
      '\\\\server\\share\\Onart',
      '/mnt/e/Studio',
      'E:',
      'E:Art',
      'E:\\Art\\..\\Other',
      'E:\\Art\\a|b',
      '\\\\wsl.localhost\\Ubuntu\\home\\x',
    ]) {
      expect(refusal(await judge(typed)).reason, typed).toBe('not-local');
    }
  });

  it('refuses every folder to the user while the anonymous session lives, and tells an agent nothing of it', async () => {
    const judge = await judgeWith({}, { sessionLive: () => true });
    expect(refusal(await judge(join(base, 'next'))).reason).toBe('anonymous');
    expect(await judge(join(base, 'next'), false)).not.toMatchObject({ reason: 'anonymous' });
  });

  it('refuses a drive this PC does not have as no-drive', async () => {
    const judge = await judgeWith({}, { driveExists: (drive) => drive !== 'Q:' });
    expect(refusal(await judge('Q:\\Onart')).reason).toBe('no-drive');
  });

  it('refuses the system drive, spelled any way', async () => {
    const judge = await judgeWith({}, { systemDrive: 'Z:', driveExists: () => true });
    for (const typed of ['Z:\\Onart', 'z:/onart/data', 'Z:\\']) {
      expect(refusal(await judge(typed)).reason, typed).toBe('system-drive');
    }
  });

  it('refuses the system drive of this PC by itself, and not at all for an installed app', async () => {
    const repo = await judgeWith({}, { driveExists: () => true });
    expect(refusal(await repo('C:\\Onart\\data')).reason).toBe('system-drive');

    const layout = { ...runtimeLayout(), mode: 'packaged' as const };
    const config = await loadConfig({ dataDir, modelsHome: layout.modelsHome(dataDir) }, layout);
    const installed = makeDataFolderCheck({
      config: () => config,
      engineHome: () => engineHome(),
      layout,
      sessionLive: () => false,
      driveExists: () => true,
    });
    expect(await installed({ path: 'C:\\Onart\\data' }, true)).not.toMatchObject({
      reason: 'system-drive',
    });
  });
});

describe('a whole drive', () => {
  it('refuses a drive root as drive-root, however it is spelled', async () => {
    const judge = await judgeWith({}, { systemDrive: 'Z:', driveExists: () => true });
    for (const typed of ['Q:\\', 'q:/', 'Q:\\\\']) {
      expect(refusal(await judge(typed)).reason, typed).toBe('drive-root');
    }
  });
});

describe('a root', () => {
  it('is judged as its data folder, which the verdict names; a whole drive is no root, however it is reached', async () => {
    const judge = await judgeWith({}, { systemDrive: 'Z:', driveExists: () => true });
    const root = join(base, 'root');
    expect(await judge(root, true, true)).toEqual({
      ok: true,
      path: join(root, 'data'),
      kind: 'empty',
    });
    expect(refusal(await judge('Q:\\', true, true)).reason).toBe('drive-root');
    // a data folder on a drive's top stays a data folder, as it was before roots
    expect(await judge('Q:\\data')).not.toMatchObject({ reason: 'drive-root' });
  });

  it('is refused inside the install folder of an installed app, where a data folder stays allowed', async () => {
    const install = join(base, 'install');
    const layout = {
      ...runtimeLayout(),
      mode: 'packaged' as const,
      root: join(install, 'resources'),
    };
    const judge = await judgeWith({}, { layout });
    const inside = refusal(await judge(join(install, 'mine'), true, true));
    expect(inside).toMatchObject({ reason: 'inside', what: 'program' });
    expect(await judge(join(install, 'data'))).toMatchObject({ ok: true });
  });
});

describe('what it collides with', () => {
  it('refuses the data folder in force as same, however it is spelled', async () => {
    const judge = await judgeWith();
    for (const typed of [
      dataDir,
      `${dataDir}\\`,
      dataDir.toUpperCase(),
      dataDir.replaceAll('\\', '/'),
    ]) {
      expect(refusal(await judge(typed)).reason, typed).toBe('same');
    }
  });

  it('refuses a folder inside the data folder in force, and one that would hold it', async () => {
    const judge = await judgeWith();
    expect(refusal(await judge(join(dataDir, 'other')))).toMatchObject({
      reason: 'inside',
      what: 'data',
    });
    expect(refusal(await judge(base))).toMatchObject({ reason: 'holds', what: 'data' });
  });

  it('refuses a folder in or holding a model folder, the engine home or the gallery', async () => {
    const models = join(base, 'models');
    const gallery = join(base, 'art', 'gallery');
    const judge = await judgeWith({ gallery, models });
    expect(refusal(await judge(join(models, 'sub')))).toMatchObject({
      reason: 'inside',
      what: 'models',
    });
    expect(refusal(await judge(join(engineHome(), 'x')))).toMatchObject({
      reason: 'inside',
      what: 'engine',
    });
    expect(refusal(await judge(join(gallery, 'x')))).toMatchObject({
      reason: 'inside',
      what: 'gallery',
    });
    expect(refusal(await judge(join(base, 'art')))).toMatchObject({
      reason: 'holds',
      what: 'gallery',
    });
  });

  it('refuses a folder a live studio has open, and accepts one whose pid file is stale', async () => {
    const taken = join(base, 'taken');
    mkdirSync(join(taken, 'run'), { recursive: true });
    writeFileSync(
      join(taken, 'run', 'studio.pid'),
      JSON.stringify({
        pid: 4242,
        startedAt: '2026-10-18T10:00:00.000Z',
        exePath: 'x',
        port: 9300,
      }),
    );
    const alive = await judgeWith({}, { isAlive: (pid) => pid === 4242 });
    expect(refusal(await alive(taken)).reason).toBe('in-use');
    const dead = await judgeWith({}, { isAlive: () => false });
    expect(refusal(await dead(taken))).toMatchObject({ reason: 'foreign' });
  });

  it('refuses a folder it cannot write to as not-writable', async () => {
    const file = join(base, 'a-file');
    writeFileSync(file, 'x');
    const judge = await judgeWith();
    expect(refusal(await judge(join(file, 'inside-a-file'))).reason).toBe('not-writable');
  });
});

describe('what it holds', () => {
  it('takes a missing folder and an empty one as a start from scratch', async () => {
    const judge = await judgeWith();
    const missing = join(base, 'new', 'deeper');
    expect(await judge(missing)).toEqual({ ok: true, path: missing, kind: 'empty' });
    const empty = join(base, 'empty');
    mkdirSync(empty);
    expect(await judge(empty)).toEqual({ ok: true, path: empty, kind: 'empty' });
  });

  it('reads the projects and frames of an Onart folder, and leaves it exactly as it was', async () => {
    const folder = join(base, 'old-data');
    onartFolder(folder, 3, 5);
    const before = {
      names: readdirSync(folder).sort(),
      db: readFileSync(join(folder, 'studio.db')),
    };
    const judge = await judgeWith();
    expect(await judge(folder)).toEqual({
      ok: true,
      path: folder,
      kind: 'onart',
      projects: 3,
      frames: 5,
    });
    expect(readdirSync(folder).sort()).toEqual(before.names);
    expect(readFileSync(join(folder, 'studio.db')).equals(before.db)).toBe(true);
  });

  it('refuses a database from a newer Onart as database-newer', async () => {
    const folder = join(base, 'future');
    onartFolder(folder, 1, 0);
    const db = new DatabaseSync(join(folder, 'studio.db'));
    db.exec(
      "INSERT INTO schema_version (version, name, applied_at) VALUES (99, '099-from-the-future', 'now')",
    );
    db.close();
    expect(refusal(await (await judgeWith())(folder)).reason).toBe('database-newer');
  });

  it('refuses a studio.db it cannot read, and a non-empty folder without one as foreign', async () => {
    const broken = join(base, 'broken');
    mkdirSync(broken);
    writeFileSync(join(broken, 'studio.db'), 'not a database, only some text in a file');
    const judge = await judgeWith();
    expect(refusal(await judge(broken)).reason).toBe('unreadable');
    const foreign = join(base, 'photos');
    mkdirSync(foreign);
    writeFileSync(join(foreign, 'holiday.jpg'), 'x');
    expect(refusal(await judge(foreign)).reason).toBe('foreign');
    const file = join(base, 'plain.txt');
    writeFileSync(file, 'x');
    expect(refusal(await judge(file)).reason).toBe('foreign');
  });
});
