/**
 * The scripted install and uninstall of the installer,
 * on the repo's Node 26:

 *   node scripts/check-installer.ts --with-consent [--installer <exe>] [--scratch <dir>]

 * Writes on this PC, which is why the flag is required. The user's consent to exactly this check is
 * on record; the flag stays so a stray run can not happen. It writes the
 * installer's HKCU keys (an uninstall entry, `InstallLocation`), the per-user Start Menu shortcut
 * `Onart.lnk`, and two HKCU Run values (`OnartInstallerCheck`, `OnartInstallerCheckDecoy`)
 * that the script plants and always deletes. The files go into `--scratch` (default a new folder
 * under `<repo>\.cache\tmp`), never `E:\Studio`, never the user's data dir.

 * Refuses to start while an Onart is installed (an uninstall entry named Onart or the shortcut), so
 * it can not touch a real install. The sequence and its checks are `check-installer/steps.ts`
 * `runCheck`. On success the scratch folder is deleted (the script made it); on a failure it stays
 * for inspection and the script prints what may still be registered.
 * Exit codes: 0 all checks passed, 1 a check failed, 2 refused (no consent, bad folder, installer
 * missing, an Onart installed), 10 not Node 26.
 */
import './node-guard.ts';

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { PRODUCT_NAME } from '../packages/contracts/src/product.ts';

import { installerName } from './build-installer/plan.ts';
import { CONSENT_FLAG, checkLayout, scratchProblem } from './check-installer/plan.ts';
import {
  formatReport,
  isEmptyOrMissing,
  preflightProblem,
  realPorts,
  runCheck,
} from './check-installer/steps.ts';

import type { CheckPorts } from './check-installer/steps.ts';

const REPO = resolve(import.meta.dirname, '..');
const USAGE = `node scripts/check-installer.ts --${CONSENT_FLAG} [--installer <exe>] [--scratch <dir>]`;

/** Ends the run as refused: exit code 2. */
const refuse = (message: string): never => {
  console.error(`check-installer: ${message}\nusage: ${USAGE}`);
  process.exit(2);
};

/** The environment variable `name`, or a refusal. */
const envOrRefuse = (name: string): string => {
  const value = process.env[name] ?? '';
  return value === '' ? refuse(`${name} is not set`) : value;
};

/** The installer, the roaming AppData and the (new or empty) scratch folder, or a refusal. */
const readInputs = (): {
  installer: string;
  appData: string;
  localAppData: string;
  scratch: string;
} => {
  const { values } = parseArgs({
    options: {
      [CONSENT_FLAG]: { type: 'boolean' },
      installer: { type: 'string' },
      scratch: { type: 'string' },
    },
    strict: true,
  });
  if (values[CONSENT_FLAG] !== true) {
    refuse(
      "this writes HKCU keys and a Start Menu shortcut on this PC: it runs only with the user's consent",
    );
  }
  const { version } = JSON.parse(
    readFileSync(join(REPO, 'apps', 'server', 'package.json'), 'utf8'),
  ) as { version: string };
  const installer = resolve(
    values.installer ?? join(REPO, '.cache', 'installer', 'dist', installerName(version)),
  );
  if (!existsSync(installer))
    refuse(`${installer} does not exist: build it with scripts/build-installer.ts`);
  const appData = envOrRefuse('APPDATA');
  const localAppData = envOrRefuse('LOCALAPPDATA');

  const tmpRoot = join(REPO, '.cache', 'tmp');
  mkdirSync(tmpRoot, { recursive: true });
  const scratch = resolve(values.scratch ?? mkdtempSync(join(tmpRoot, 'check-installer-')));
  const problem = scratchProblem(scratch, REPO, {
    exists: existsSync(scratch),
    empty: isEmptyOrMissing(scratch),
  });
  if (problem !== undefined) refuse(problem);
  return { installer, appData, localAppData, scratch };
};

/** What a failed run leaves: the scratch folder, and the uninstall entry to remove by hand if any. */
const failureNote = (ports: CheckPorts, scratch: string): string => {
  const install = join(scratch, PRODUCT_NAME);
  const left = ports.uninstallEntries().filter((entry) => entry.installLocation === install);
  const entries = existsSync(scratch) ? readdirSync(scratch).length : 0;
  const registered =
    left.length > 0
      ? `\nstill registered: ${left.map((entry) => entry.key).join(', ')}; run "${join(install, `Uninstall ${PRODUCT_NAME}.exe`)}" to remove it`
      : '';
  return `scratch folder kept: ${scratch} (${String(entries)} entries)${registered}`;
};

const run = (): void => {
  const { installer, appData, localAppData, scratch } = readInputs();
  const ports = realPorts(appData, localAppData, PRODUCT_NAME);
  const blocked = preflightProblem(ports);
  if (blocked !== undefined) refuse(blocked);

  console.log(`check-installer: ${installer}\n  scratch: ${scratch}`);
  const steps = runCheck(ports, checkLayout(scratch), { installer, product: PRODUCT_NAME });
  console.log(formatReport(steps));
  if (steps.every((step) => step.ok)) {
    rmSync(scratch, { recursive: true, force: true });
    console.log('scratch folder deleted');
    return;
  }
  console.error(failureNote(ports, scratch));
  process.exitCode = 1;
};

try {
  run();
} catch (error) {
  console.error(`check-installer: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
