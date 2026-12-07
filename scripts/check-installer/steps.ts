/**
 * The doing half of the scripted install and uninstall check: seeds a stand-in data dir
 * in a scratch folder, installs the real installer into the scratch folder, plants autostart values,
 * upgrades, uninstalls, and compares. The registry, the Start Menu and the processes sit behind
 * {@link CheckPorts}, so `steps.test.ts` runs the whole sequence on a fake installer; only
 * `realPorts` touches HKCU, and only `scripts/check-installer.ts` calls it, after the user's consent.
 */
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { PRODUCT_NAME } from '../../packages/contracts/src/product.ts';
import { POINTER_FILE } from '../build-installer/guards.ts';

import {
  DECOY_RUN_NAME,
  PLANTED_RUN_NAME,
  RUN_KEY,
  UNINSTALL_KEY,
  describeDiff,
  diffTrees,
  installArgs,
  parseRegValues,
  parseUninstallEntries,
  runValueData,
  sameTree,
  startMenuLink,
  uninstallArgs,
  UPDATER_FOLDER,
  updaterDir,
} from './plan.ts';

import type { CheckLayout, TreeHash, UninstallEntry } from './plan.ts';

/** Everything the check needs from the machine; `realPorts` binds it, the test fakes it. */
export interface CheckPorts {
  /** Runs `exe` with `args` to its end and returns its exit code (null: it did not run). */
  run(exe: string, args: readonly string[]): number | null;
  /** The uninstall entries of the current user. */
  uninstallEntries(): readonly UninstallEntry[];
  /** The HKCU Run values, name → data. */
  runValues(): Readonly<Record<string, string>>;
  setRunValue(name: string, data: string): void;
  /** Deletes the value; a missing one is not an error. */
  deleteRunValue(name: string): void;
  /** Whether the product's Start Menu shortcut exists. */
  startMenuLinkExists(): boolean;
  /** Whether the installer-store folder `%LOCALAPPDATA%\<package>-updater` exists (a copy of the installer on C:). */
  updaterDirExists(): boolean;
}

/** One line of the report. */
export interface CheckStep {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

/**
 * sha256 of every file under `dir` by relative path (forward slashes); a folder is `dir`. A missing
 * `dir` is an empty tree. Reads bytes, so a file that changed by one byte differs.
 */
export const hashTree = (dir: string): Map<string, string> => {
  const tree = new Map<string, string>();
  if (!existsSync(dir)) return tree;
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      const key = relative(dir, path).replaceAll('\\', '/');
      if (entry.isDirectory()) {
        tree.set(key, 'dir');
        walk(path);
      } else {
        tree.set(key, createHash('sha256').update(readFileSync(path)).digest('hex'));
      }
    }
  };
  walk(dir);
  return tree;
};

const put = (file: string, content: string | Buffer): void => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
};

/**
 * The stand-in for the gallery, the database and the settings: a nested tree with a 1 MiB random
 * file, an empty folder and a file with a Ukrainian name. Plain files, as the real data is.
 */
export const seedData = (layout: CheckLayout): void => {
  put(join(layout.dataDir, 'config.json'), '{"gallery":"scratch"}\n');
  put(join(layout.dataDir, 'onart.sqlite'), randomBytes(1024 * 1024));
  put(join(layout.dataDir, 'gallery', 'проєкт', 'кадр.png'), randomBytes(64 * 1024));
  put(join(layout.dataDir, 'gallery', 'a', 'b', 'c.txt'), 'deep\n');
  mkdirSync(join(layout.dataDir, 'engines', 'comfy'), { recursive: true });
  put(join(layout.foreignDir, 'keep.txt'), 'not ours\n');
};

const sameDir = (a: string, b: string): boolean =>
  resolve(a)
    .toLowerCase()
    .replace(/[\\/]+$/, '') ===
  resolve(b)
    .toLowerCase()
    .replace(/[\\/]+$/, '');

/**
 * An uninstall entry's `DisplayName` of this product, with an optional version after it (`Onart 0.1.0`), so a leftover
 * install stops the check (R8).
 */
const PRODUCT_ENTRY = new RegExp(`^${PRODUCT_NAME}( \\S+)?$`, 'i');

/** Why the check may not start on this machine, or undefined: an Onart is installed or its shortcut exists. */
export const preflightProblem = (ports: CheckPorts): string | undefined => {
  const present = ports.uninstallEntries().filter((entry) => PRODUCT_ENTRY.test(entry.displayName));
  if (present.length > 0) {
    return `${PRODUCT_NAME} is installed (${present.map((entry) => entry.installLocation).join(', ')}): the check would upgrade or remove it; uninstall it first`;
  }
  if (ports.updaterDirExists()) {
    return `the folder %LOCALAPPDATA%\\${UPDATER_FOLDER} exists: delete it first, the check asserts that an install leaves none`;
  }
  return ports.startMenuLinkExists()
    ? 'an Onart Start Menu shortcut exists: the check would replace and remove it'
    : undefined;
};

/** What a check run needs besides the ports. */
export interface CheckOptions {
  /** The installer exe under test. */
  readonly installer: string;
  /** The product name: `Onart` (the executable is `<product>.exe`). */
  readonly product: string;
}

/** What every phase of a run shares. */
interface Run {
  readonly ports: CheckPorts;
  readonly layout: CheckLayout;
  readonly options: CheckOptions;
  readonly note: (name: string, ok: boolean, detail?: string) => void;
  readonly exe: string;
  readonly uninstaller: string;
  readonly notes: string;
  /** The shell's pointer file in the install folder (`POINTER_FILE`), planted by the check. */
  readonly pointer: string;
  /** The uninstall entries that were not there before the run. */
  readonly newEntries: () => UninstallEntry[];
}

/** `identical`, or the first differences between `before` and what is in `dir` now. */
const diffOf = (before: TreeHash, dir: string): string => {
  const diff = diffTrees(before, hashTree(dir));
  return sameTree(diff) ? 'identical' : describeDiff(diff);
};

/** Whether the pointer file is still there with exactly `text`. */
const pointerIs = (run: Run, text: string): boolean =>
  existsSync(run.pointer) && readFileSync(run.pointer, 'utf8') === text;

/** The installer must turn a non-empty folder with no Onart away (exit code 2) and write nothing. */
const checkRefusal = (run: Run, foreign0: TreeHash): void => {
  const code = run.ports.run(run.options.installer, installArgs(run.layout.foreignDir));
  run.note(
    'a non-empty folder with no Onart is refused',
    code === 2 &&
      sameTree(diffTrees(foreign0, hashTree(run.layout.foreignDir))) &&
      run.newEntries().length === 0,
    `exit code ${String(code)} (2 expected); folder ${diffOf(foreign0, run.layout.foreignDir)}`,
  );
};

/** What a finished install registers: one uninstall entry, the shortcut, and no installer copy on C:. */
const checkInstallRecord = (run: Run): void => {
  const added = run.newEntries();
  run.note(
    'one uninstall entry, pointing at the scratch folder',
    added.length === 1 && sameDir(added[0]?.installLocation ?? '', run.layout.installDir),
    added.map((entry) => `${entry.key} ${entry.installLocation}`).join('; ') || 'none',
  );
  run.note('the Start Menu shortcut', run.ports.startMenuLinkExists());
  run.note(
    `no copy of the installer on C: (${UPDATER_FOLDER} is missing)`,
    !run.ports.updaterDirExists(),
  );
};

/** A silent install into the scratch folder; false when it did not produce a usable install. */
const checkInstall = (run: Run): boolean => {
  const code = run.ports.run(run.options.installer, installArgs(run.layout.installDir));
  const complete =
    existsSync(run.exe) && existsSync(join(run.layout.installDir, 'resources', 'app.asar'));
  run.note(
    'a silent install into the scratch folder',
    code === 0 && complete && existsSync(run.uninstaller),
    `exit code ${String(code)}`,
  );
  if (code !== 0 || !complete) return false;
  checkInstallRecord(run);
  return true;
};

/** Plants the foreign file, the data folder pointer and the two Run values; returns the file's text. */
const plant = (run: Run): string => {
  put(run.notes, 'a file of the user, not of the installer\n');
  run.ports.setRunValue(PLANTED_RUN_NAME, runValueData(run.exe, run.layout.dataDir));
  run.ports.setRunValue(
    DECOY_RUN_NAME,
    runValueData(join(run.layout.otherDir, 'other.exe'), run.layout.dataDir),
  );
  // The shell's pointer to the data folder: the installer never installs it, so no
  // upgrade, uninstall or reinstall may remove or rewrite it.
  put(run.pointer, `${JSON.stringify({ dataDir: run.layout.dataDir }, null, 2)}\n`);
  return readFileSync(run.notes, 'utf8');
};

/** An upgrade (`--updated`) runs the old uninstaller first; the data, the Run value and the foreign file must survive. */
const checkUpgrade = (run: Run, data0: TreeHash): void => {
  const pointer0 = readFileSync(run.pointer, 'utf8');
  const code = run.ports.run(run.options.installer, installArgs(run.layout.installDir, true));
  run.note(
    'an upgrade over the install keeps the data, the autostart value and the foreign file',
    code === 0 &&
      sameTree(diffTrees(data0, hashTree(run.layout.dataDir))) &&
      PLANTED_RUN_NAME in run.ports.runValues() &&
      existsSync(run.notes) &&
      existsSync(run.exe),
    `exit code ${String(code)}; data ${diffOf(data0, run.layout.dataDir)}`,
  );
  run.note('an upgrade keeps the data folder pointer', pointerIs(run, pointer0));
};

/** The uninstaller: removes what was installed and its own values, and nothing else. */
const checkUninstall = (run: Run, data0: TreeHash, notes0: string, pointer0: string): void => {
  const { layout, ports, options } = run;
  const code = ports.run(run.uninstaller, uninstallArgs(layout.installDir));
  run.note('the uninstaller exits 0', code === 0, `exit code ${String(code)}`);
  run.note(
    'the data dir is byte for byte the same',
    sameTree(diffTrees(data0, hashTree(layout.dataDir))),
    diffOf(data0, layout.dataDir),
  );
  run.note(
    'the foreign file in the install folder survives',
    existsSync(run.notes) && readFileSync(run.notes, 'utf8') === notes0,
  );
  run.note(
    'the installed files and folders are gone',
    !existsSync(run.exe) &&
      !existsSync(join(layout.installDir, 'resources')) &&
      !existsSync(join(layout.installDir, 'locales')),
  );
  const left = existsSync(layout.installDir) ? readdirSync(layout.installDir).sort() : [];
  const expected = ['notes.txt', POINTER_FILE, `Uninstall ${options.product}.exe`].sort();
  run.note('the data folder pointer survives the uninstall', pointerIs(run, pointer0));
  run.note(
    'only the foreign file, the pointer and the running uninstaller are left',
    left.join('|').toLowerCase() === expected.join('|').toLowerCase(),
    left.join(', ') || 'nothing',
  );
  const runs = ports.runValues();
  run.note('the autostart value of this install is gone', !(PLANTED_RUN_NAME in runs));
  run.note('the autostart value of another program stays', DECOY_RUN_NAME in runs);
  run.note('the uninstall entry is gone', run.newEntries().length === 0);
  run.note('the Start Menu shortcut is gone', !ports.startMenuLinkExists());
  run.note('no copy of the installer on C: after the uninstall', !ports.updaterDirExists());
};

/**
 * Reinstalling into the folder an uninstall left (the pointer and the uninstaller; the foreign
 * file is removed first, it would rightly be refused) must work and keep the pointer; then the
 * second uninstall leaves the same. Without this a lead who uninstalls Onart can not install it again.
 */
const checkReinstall = (run: Run, pointer0: string): void => {
  const { layout, ports } = run;
  rmSync(run.notes, { force: true });
  const code = ports.run(run.options.installer, installArgs(layout.installDir));
  run.note(
    'a reinstall into the folder an uninstall left is accepted',
    code === 0 && existsSync(run.exe) && existsSync(run.uninstaller),
    `exit code ${String(code)}`,
  );
  run.note('the data folder pointer is the same after the reinstall', pointerIs(run, pointer0));
  run.note('no copy of the installer on C: after the reinstall', !ports.updaterDirExists());
  const closing = ports.run(run.uninstaller, uninstallArgs(layout.installDir));
  run.note(
    'the second uninstall exits 0 and leaves no entry',
    closing === 0 && run.newEntries().length === 0,
    `exit code ${String(closing)}`,
  );
};

/**
 * Runs the sequence and returns every step's verdict. Throws nothing for a failed expectation;
 * stops early only when the install itself failed. The planted Run values are always deleted at the
 * end. The caller deletes the scratch folder (it made it).
 *
 * The sequence: a foreign folder is refused (exit code 2, nothing written); an install into the
 * scratch `Onart`; the autostart values, a foreign file and the data folder pointer are
 * planted; an upgrade over it keeps them (`--updated`); the uninstaller runs; then the data dir is
 * compared byte for byte, the foreign file must remain, the installed names must be gone and
 * nothing else touched; a reinstall into the leftovers must work. The installer-store folder on C:
 * must be missing after the install, the uninstall and the reinstall.
 */
export const runCheck = (
  ports: CheckPorts,
  layout: CheckLayout,
  options: CheckOptions,
): CheckStep[] => {
  const steps: CheckStep[] = [];
  const keysBefore = new Set(ports.uninstallEntries().map((entry) => entry.key));
  const run: Run = {
    ports,
    layout,
    options,
    note: (name, ok, detail = '') => {
      steps.push({ name, ok, detail });
    },
    exe: join(layout.installDir, `${options.product}.exe`),
    uninstaller: join(layout.installDir, `Uninstall ${options.product}.exe`),
    notes: join(layout.installDir, 'notes.txt'),
    pointer: join(layout.installDir, POINTER_FILE),
    newEntries: () => ports.uninstallEntries().filter((entry) => !keysBefore.has(entry.key)),
  };
  seedData(layout);
  const data0 = hashTree(layout.dataDir);
  try {
    checkRefusal(run, hashTree(layout.foreignDir));
    if (!checkInstall(run)) return steps;
    const notes0 = plant(run);
    const pointer0 = readFileSync(run.pointer, 'utf8');
    checkUpgrade(run, data0);
    checkUninstall(run, data0, notes0, pointer0);
    checkReinstall(run, pointer0);
    return steps;
  } finally {
    ports.deleteRunValue(PLANTED_RUN_NAME);
    ports.deleteRunValue(DECOY_RUN_NAME);
  }
};

/** The check lines as text: one per step, `ok` or `FAIL`, then the verdict. */
export const formatReport = (steps: readonly CheckStep[]): string => {
  const lines = steps.map(
    (step) =>
      `${step.ok ? 'ok  ' : 'FAIL'} ${step.name}${step.detail === '' ? '' : ` (${step.detail})`}`,
  );
  const failed = steps.filter((step) => !step.ok).length;
  return `${lines.join('\n')}\n${failed === 0 ? `all ${String(steps.length)} checks passed` : `${String(failed)} of ${String(steps.length)} checks FAILED`}`;
};

/** `reg query` output of `key`, or an empty string when the key is absent. */
const regQuery = (key: string, extra: readonly string[]): string => {
  const result = spawnSync('reg', ['query', key, ...extra], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout : '';
};

/**
 * The real machine: `reg.exe` for HKCU, `existsSync` for the Start Menu link, a synchronous child
 * for the installer. It writes only the two Run values the check names and what the installer and
 * uninstaller write themselves.
 */
export const realPorts = (appData: string, localAppData: string, product: string): CheckPorts => ({
  run: (exe, args) =>
    spawnSync(exe, [...args], {
      stdio: 'ignore',
      timeout: 10 * 60 * 1000,
      windowsVerbatimArguments: true,
    }).status,
  uninstallEntries: () => parseUninstallEntries(regQuery(UNINSTALL_KEY, ['/s'])),
  runValues: () => parseRegValues(regQuery(RUN_KEY, [])),
  setRunValue: (name, data) => {
    execFileSync('reg', ['add', RUN_KEY, '/v', name, '/t', 'REG_SZ', '/d', data, '/f'], {
      stdio: 'ignore',
    });
  },
  deleteRunValue: (name) => {
    spawnSync('reg', ['delete', RUN_KEY, '/v', name, '/f'], { stdio: 'ignore' });
  },
  startMenuLinkExists: () => existsSync(startMenuLink(appData, product)),
  updaterDirExists: () => existsSync(updaterDir(localAppData)),
});

/** True when `path` is an existing folder with no entries, or does not exist. */
export const isEmptyOrMissing = (path: string): boolean =>
  !existsSync(path) || (statSync(path).isDirectory() && readdirSync(path).length === 0);
