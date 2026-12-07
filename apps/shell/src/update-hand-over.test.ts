import { join } from 'node:path';

import { UPDATE_INSTALLER_ARGS, UPDATE_FOLDER, UPDATE_RECORD_FILE } from '@onart/contracts/light';
import { describe, expect, it } from 'vitest';

import { problemPage } from './notice-page.ts';
import { installQuit } from './quit.ts';
import { launcherArgs } from './server-lifecycle.ts';
import { actionUrl } from './shell-page.ts';
import {
  HAND_OVER_POLL_MS,
  previousInstaller,
  watchUpdateHandOver,
  withdrawHandedRecord,
} from './update-hand-over.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { settle } from './testing/fakes-tray.ts';

const CONFIG = { dataDir: join('E:\\', 'scratch', 'data'), port: 9301, buildId: FAKE_BUILD_ID };
const INSTALLER = 'Onart-Setup-0.2.0.exe';
const INSTALLER_PATH = join(CONFIG.dataDir, UPDATE_FOLDER, INSTALLER);

const RECORD = join(CONFIG.dataDir, UPDATE_FOLDER, UPDATE_RECORD_FILE);
const HANDED = JSON.stringify({
  from: '0.1.0',
  to: '0.2.0',
  state: 'handed',
  installer: INSTALLER,
  previous: null,
});

/** The shell with the installer in the updates folder, the record the act wrote, and a hand-over watch on a fake clock. */
const watching = () => {
  const shell = fakeShell();
  shell.files.texts.set(INSTALLER_PATH, 'installer');
  shell.files.texts.set(RECORD, HANDED);
  const quit = installQuit(shell.ports, CONFIG);
  const paused: string[] = [];
  const stop = watchUpdateHandOver({
    ports: shell.ports,
    config: CONFIG,
    quit,
    watch: { pause: () => paused.push('pause'), resume: () => undefined, dispose: () => undefined },
  });
  return { shell, paused, stop };
};

describe('the hand-over of an update', () => {
  it('stops the studio once as an agent’s quit does, starts the installer with the update’s arguments, and only then exits', async () => {
    const { shell, paused } = watching();
    shell.api.handOver = INSTALLER;

    shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();

    expect(paused).toEqual(['pause']);
    expect(shell.launcher.runs.map((run) => [run.command, run.args])).toEqual([
      ['down', launcherArgs(CONFIG)],
    ]);
    expect(shell.installer.started).toEqual([
      { file: INSTALLER_PATH, args: UPDATE_INSTALLER_ARGS },
    ]);
    expect(shell.app.exits).toEqual([0]);
  });

  it('claims the record before the stop, so the act’s withdraw leaves it, and stops nothing when the act has already withdrawn it', async () => {
    const claimed = watching();
    claimed.shell.api.handOver = INSTALLER;
    claimed.shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();
    expect(JSON.parse(claimed.shell.files.texts.get(RECORD) ?? '')).toMatchObject({
      state: 'claimed',
      to: '0.2.0',
    });
    expect(claimed.shell.installer.started).toHaveLength(1);

    const withdrawn = watching();
    withdrawn.shell.files.texts.set(RECORD, 'null\n');
    withdrawn.shell.api.handOver = INSTALLER;
    withdrawn.shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();
    expect(withdrawn.paused).toEqual([]);
    expect(withdrawn.shell.launcher.runs).toEqual([]);
    expect(withdrawn.shell.installer.started).toEqual([]);
    expect(withdrawn.shell.app.exits).toEqual([]);
  });

  it('hears nothing until the act hands the studio over, and runs no file the studio did not leave in the updates folder', async () => {
    const { shell } = watching();

    shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();
    expect(shell.launcher.runs).toEqual([]);

    shell.api.handOver = '..\\evil.exe';
    shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();
    shell.api.handOver = 'Onart-Setup-9.9.9.exe';
    shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();

    expect(shell.launcher.runs).toEqual([]);
    expect(shell.installer.started).toEqual([]);
  });

  it('exits without the installer when something of ours still runs and the user chooses to leave it', async () => {
    const { shell } = watching();
    shell.leftovers.sequence = [[{ kind: 'engine', pid: 7 }], [{ kind: 'engine', pid: 7 }]];
    const withReport = installQuit(
      { ...shell.ports, report: { show: () => Promise.resolve('exit'), raise: () => undefined } },
      CONFIG,
    );

    await withReport.handOver(() => Promise.resolve(true));

    expect(shell.installer.started).toEqual([]);
    expect(shell.app.exits).toEqual([0]);
  });
});

describe('a studio that makes way for the other copy of Onart', () => {
  it('closes the window with it, on a shell that has no installer to run (the dev copy) too', async () => {
    const shell = fakeShell();
    const quit = installQuit(shell.ports, CONFIG);
    const paused: string[] = [];
    watchUpdateHandOver({
      ports: { ...shell.ports, installer: undefined },
      config: CONFIG,
      quit,
      watch: {
        pause: () => paused.push('pause'),
        resume: () => undefined,
        dispose: () => undefined,
      },
    });
    shell.api.madeWay = true;

    shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();

    expect(paused).toEqual(['pause']);
    expect(shell.installer.started).toEqual([]);
    expect(shell.app.exits).toEqual([0]);
  });
});

describe('an update that never reaches its installer', () => {
  const handed = HANDED;

  it('withdraws the record the studio wrote when the installer cannot be started, so a later install by hand is no update’s first start', async () => {
    const { shell } = watching();
    shell.files.texts.set(RECORD, handed);
    shell.installer.fails = true;
    shell.api.handOver = INSTALLER;

    shell.clock.advance(HAND_OVER_POLL_MS);
    await settle();

    expect(JSON.parse(shell.files.texts.get(RECORD) ?? '')).toBeNull();
    expect(shell.app.exits).toEqual([0]);
  });

  it('withdraws it too when the user leaves what still runs, and keeps the record of a finished update', async () => {
    const { shell } = watching();
    shell.files.texts.set(RECORD, handed);
    shell.leftovers.sequence = [[{ kind: 'engine', pid: 7 }], [{ kind: 'engine', pid: 7 }]];
    const leaving = installQuit(
      { ...shell.ports, report: { show: () => Promise.resolve('exit'), raise: () => undefined } },
      CONFIG,
    );

    await leaving.handOver(
      () => Promise.resolve(true),
      () => withdrawHandedRecord(shell.ports, CONFIG.dataDir),
    );
    expect(JSON.parse(shell.files.texts.get(RECORD) ?? '')).toBeNull();

    const started = JSON.stringify({ ...JSON.parse(handed), state: 'started' });
    shell.files.texts.set(RECORD, started);
    await withdrawHandedRecord(shell.ports, CONFIG.dataDir);
    expect(shell.files.texts.get(RECORD)).toBe(started);
  });
});

describe('the way back after a first start that could not migrate', () => {
  const record = (state: string, previous: string | null) =>
    JSON.stringify({ from: '0.1.0', to: '0.2.0', state, installer: INSTALLER, previous });

  it('names the kept installer only for a failed update whose previous installer is still there, and the page then offers it', async () => {
    const { files } = fakeShell();
    files.texts.set(RECORD, record('failed', 'Onart-Setup-0.1.0.exe'));
    expect(await previousInstaller({ files }, CONFIG.dataDir)).toBeUndefined();

    files.texts.set(join(CONFIG.dataDir, UPDATE_FOLDER, 'Onart-Setup-0.1.0.exe'), 'installer');
    expect(await previousInstaller({ files }, CONFIG.dataDir)).toBe(
      join(CONFIG.dataDir, UPDATE_FOLDER, 'Onart-Setup-0.1.0.exe'),
    );

    files.texts.set(RECORD, record('started', 'Onart-Setup-0.1.0.exe'));
    expect(await previousInstaller({ files }, CONFIG.dataDir)).toBeUndefined();
    files.texts.set(RECORD, record('failed', null));
    expect(await previousInstaller({ files }, CONFIG.dataDir)).toBeUndefined();

    const page = problemPage({ kind: 'migration-failed', logTail: '' }, { wayBack: true }).html;
    expect(page).toContain(actionUrl('previous-version'));
    expect(problemPage({ kind: 'migration-failed', logTail: '' }).html).not.toContain(
      actionUrl('previous-version'),
    );
  });
});
