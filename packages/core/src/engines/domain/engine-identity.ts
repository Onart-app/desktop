import { normalizePath } from '@onart/contracts';

import { commandLineArgs, isInsideFolder } from '../../processes/index.ts';

import type { ProcessFacts } from '../../processes/index.ts';

/**
 * Who our engine is: its exe lives under the engine home (the venv launcher and the managed
 * interpreter both do) and its argv names our data dir after `--data-dir`.
 */
export interface EngineIdentity {
  /** The engine home, e.g. `E:\MyStudio\engines\comfy`. */
  readonly home: string;
  /** The studio's data dir, as passed to `launch.py --data-dir`. */
  readonly dataDir: string;
}

/** The value after `--data-dir` in a command line (either `--data-dir X` or `--data-dir=X`). */
const dataDirArg = (commandLine: string): string | undefined => {
  const args = commandLineArgs(commandLine);
  for (const [index, arg] of args.entries()) {
    if (arg === '--data-dir') {
      return args[index + 1];
    }
    if (arg.startsWith('--data-dir=')) {
      return arg.slice('--data-dir='.length);
    }
  }
  return undefined;
};

/**
 * True when a process is an engine of ours: its exe lies under the engine home and its argv
 * runs `launch.py` with our data dir. Anything else on the port is foreign and never touched.
 */
export const isOwnEngineProcess = (facts: ProcessFacts, identity: EngineIdentity): boolean => {
  if (facts.exePath === null || facts.commandLine === null) {
    return false;
  }
  if (!isInsideFolder(facts.exePath, identity.home)) {
    return false;
  }
  if (!commandLineArgs(facts.commandLine).some((arg) => /(^|[\\/])launch\.py$/i.test(arg))) {
    return false;
  }
  const dataDir = dataDirArg(facts.commandLine);
  return dataDir !== undefined && normalizePath(dataDir) === normalizePath(identity.dataDir);
};
