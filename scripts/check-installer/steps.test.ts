import {
  existsSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { PROGRAM_FOLDER } from '../../packages/contracts/src/install-folders.ts';
import { POINTER_FILE } from '../build-installer/guards.ts';
import { DECOY_RUN_NAME, PLANTED_RUN_NAME, checkLayout, startMenuLink } from './plan.ts';
import { formatReport, hashTree, preflightProblem, runCheck, seedData } from './steps.ts';

import type { UninstallEntry } from './plan.ts';
import type { CheckPorts } from './steps.ts';

const root = mkdtempSync(join(tmpdir(), 'check-installer-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let counter = 0;
const freshLayout = () => {
  counter += 1;
  return checkLayout(join(root, `case-${String(counter)}`));
};

const OPTIONS = { installer: 'Onart-Setup.exe', product: 'Onart' };
const FILES = ['Onart.exe', 'LICENSE.electron.txt', 'resources\\app.asar', 'locales\\en.pak'];

/** How the fake uninstaller misbehaves, if at all. */
type Fault =
  | 'none'
  | 'wipes-folder'
  | 'wipes-data'
  | 'wipes-pointer'
  | 'keeps-run-value'
  | 'no-refusal'
  | 'keeps-installer-copy'
  | 'refuses-reinstall';

/**
 * A fake machine: the installer writes the installed names and registers an entry, the uninstaller
 * removes them as `guards.nsh` does (or breaks one rule, per `fault`). Registry and shortcut are maps.
 */
const fakeMachine = (fault: Fault, preset: { entries?: UninstallEntry[] } = {}) => {
  const entries: UninstallEntry[] = [...(preset.entries ?? [])];
  const runValues = new Map<string, string>();
  const state = { link: false, updater: false };
  const deleted: string[] = [];
  const dirOf = (args: readonly string[]): string =>
    (args.find((arg) => arg.startsWith('/D=') || arg.startsWith('_?=')) ?? '').slice(3);
  const install = (dir: string): void => {
    for (const file of FILES) {
      const path = join(dir, file.replaceAll('\\', '/'));
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, 'installed');
    }
    writeFileSync(join(dir, 'Uninstall Onart.exe'), 'uninstaller');
    state.updater = fault === 'keeps-installer-copy';
  };
  const uninstall = (dir: string, updated: boolean): void => {
    if (fault === 'wipes-folder') {
      rmSync(dir, { recursive: true, force: true });
      return;
    }
    for (const file of FILES) rmSync(join(dir, file.replaceAll('\\', '/')), { force: true });
    rmSync(join(dir, 'resources'), { recursive: true, force: true });
    rmSync(join(dir, 'locales'), { recursive: true, force: true });
    if (!updated && fault !== 'keeps-run-value') runValues.delete(PLANTED_RUN_NAME);
    if (fault === 'wipes-data') {
      rmSync(join(dir, '..', '..', 'data', 'config.json'), { force: true });
    }
    if (fault === 'wipes-pointer') rmSync(join(dir, POINTER_FILE), { force: true });
  };
  const ports: CheckPorts = {
    run: (exe, args) => {
      const dir = dirOf(args);
      if (exe.endsWith('Uninstall Onart.exe')) {
        uninstall(dir, false);
        entries.length = 0;
        state.link = false;
        return 0;
      }
      // `/D=` names the Onart folder: the program goes into its program folder
      const program = join(dir, PROGRAM_FOLDER);
      const own = existsSync(join(program, 'Onart.exe'));
      if (!own && refuses(dir, fault)) return 2;
      if (args.includes('--updated')) uninstall(program, true);
      install(program);
      entries.length = 0;
      entries.push({ key: '{GUID}', displayName: 'Onart', installLocation: program });
      state.link = true;
      return 0;
    },
    uninstallEntries: () => [...entries],
    runValues: () => Object.fromEntries(runValues),
    setRunValue: (name, data) => {
      runValues.set(name, data);
    },
    deleteRunValue: (name) => {
      deleted.push(name);
      runValues.delete(name);
    },
    startMenuLinkExists: () => state.link,
    updaterDirExists: () => state.updater,
  };
  return { ports, runValues, deleted };
};

/** Whether the fake installer turns the Onart folder `dir` away: anything but a program folder of leftovers. */
const refuses = (dir: string, fault: Fault): boolean => {
  if (!existsSync(dir) || fault === 'no-refusal' || !readNonEmpty(dir)) return false;
  const kept = [POINTER_FILE, 'Uninstall Onart.exe'];
  const program = join(dir, PROGRAM_FOLDER);
  return (
    fault === 'refuses-reinstall' ||
    !readdirSync(dir).every((name) => name === PROGRAM_FOLDER) ||
    !readdirSync(program).every((name) => kept.includes(name))
  );
};

const readNonEmpty = (dir: string): boolean => hashTree(dir).size > 0;

const failed = (steps: ReturnType<typeof runCheck>): string[] =>
  steps.filter((step) => !step.ok).map((step) => step.name);

describe('seedData and hashTree', () => {
  it('hashes bytes: equal trees match, one changed byte shows, a missing folder is empty', () => {
    const layout = freshLayout();
    seedData(layout);
    const before = hashTree(layout.dataDir);
    expect(before.size).toBeGreaterThan(6);
    expect(before.get('gallery')).toBe('dir');
    expect(hashTree(join(root, 'nope')).size).toBe(0);
    const file = join(layout.dataDir, 'gallery', 'a', 'b', 'c.txt');
    writeFileSync(file, 'deeP\n');
    expect(hashTree(layout.dataDir).get('gallery/a/b/c.txt')).not.toBe(
      before.get('gallery/a/b/c.txt'),
    );
    expect(existsSync(join(layout.foreignDir, 'keep.txt'))).toBe(true);
  });
});

describe('preflightProblem', () => {
  it('refuses a machine that has an Onart installed or its shortcut, and passes a clean one', () => {
    const clean = fakeMachine('none');
    expect(preflightProblem(clean.ports)).toBeUndefined();
    const installed = fakeMachine('none', {
      entries: [{ key: '{X}', displayName: 'Onart', installLocation: 'E:\\Studio' }],
    });
    expect(preflightProblem(installed.ports)).toMatch(/E:\\Studio/);
    const other = fakeMachine('none', {
      entries: [{ key: '{Y}', displayName: 'Other', installLocation: 'E:\\Other' }],
    });
    expect(preflightProblem(other.ports)).toBeUndefined();
    const versioned = fakeMachine('none', {
      entries: [{ key: '{Z}', displayName: 'Onart 0.1.0', installLocation: 'E:\\Left' }],
    });
    expect(preflightProblem(versioned.ports)).toMatch(/E:\\Left/);
    const linked = fakeMachine('none');
    linked.ports.startMenuLinkExists = () => true;
    expect(preflightProblem(linked.ports)).toMatch(/Start Menu/);
    expect(startMenuLink('A', 'Onart')).toContain('Onart.lnk');
  });
});

describe('runCheck on a fake machine', () => {
  it('passes when the uninstaller removes only what was installed', () => {
    const machine = fakeMachine('none');
    const steps = runCheck(machine.ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toEqual([]);
    expect(steps.length).toBeGreaterThanOrEqual(12);
    expect(machine.deleted.sort()).toEqual([DECOY_RUN_NAME, PLANTED_RUN_NAME].sort());
    expect([...machine.runValues.keys()]).toEqual([]);
    expect(formatReport(steps)).toMatch(/all \d+ checks passed$/);
  });

  it('catches an uninstaller that deletes the whole install folder, a foreign file with it', () => {
    const steps = runCheck(fakeMachine('wipes-folder').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toEqual(
      expect.arrayContaining([
        'an upgrade over the install keeps the data, the autostart value and the foreign file',
        'the foreign file in the install folder survives',
      ]),
    );
  });

  it('catches an uninstaller that touches the data dir', () => {
    const steps = runCheck(fakeMachine('wipes-data').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toContain('the data dir is byte for byte the same');
  });

  it('catches an uninstaller that removes the data folder pointer', () => {
    const steps = runCheck(fakeMachine('wipes-pointer').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toEqual(
      expect.arrayContaining([
        'the data folder pointer survives the uninstall',
        'the data folder pointer is the same after the reinstall',
      ]),
    );
  });

  it('catches an uninstaller that leaves the autostart value', () => {
    const steps = runCheck(fakeMachine('keeps-run-value').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toEqual(['the autostart value of this install is gone']);
    expect(formatReport(steps)).toMatch(/1 of \d+ checks FAILED$/);
  });

  it('catches an installer that accepts a foreign folder', () => {
    const steps = runCheck(fakeMachine('no-refusal').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toContain('a non-empty folder with no Onart is refused');
  });

  it('catches an installer that leaves a copy of itself on C:', () => {
    const steps = runCheck(fakeMachine('keeps-installer-copy').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toContain('no copy of the installer on C: (onart-updater is missing)');
  });

  it('catches an installer that refuses the folder an uninstall left', () => {
    const steps = runCheck(fakeMachine('refuses-reinstall').ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toContain('a reinstall into the folder an uninstall left is accepted');
  });

  it('refuses to start while the installer-store folder exists', () => {
    const machine = fakeMachine('none');
    machine.ports.updaterDirExists = () => true;
    expect(preflightProblem(machine.ports)).toMatch(/onart-updater/);
  });

  it('stops after a failed install and still deletes the planted values', () => {
    const machine = fakeMachine('none');
    machine.ports.run = () => 1;
    const steps = runCheck(machine.ports, freshLayout(), OPTIONS);
    expect(failed(steps)).toContain('a silent install into the scratch folder');
    expect(steps.at(-1)?.name).toBe('a silent install into the scratch folder');
    expect(machine.deleted).toContain(PLANTED_RUN_NAME);
  });

  it('leaves the foreign folder of the refusal step as it was', () => {
    const layout = freshLayout();
    runCheck(fakeMachine('none').ports, layout, OPTIONS);
    expect(readFileSync(join(layout.foreignDir, 'keep.txt'), 'utf8')).toBe('not ours\n');
  });
});
