/**
 * The tests' guard of the studio's real engines folder: the repository's main tree keeps the user's engine and his
 * llama.cpp builds in `engines/`, and a test studio's engines root is always a folder of its own. Installing the guard wraps the
 * `node:fs` calls that make, write, move or remove something, and a call that names a path inside a guarded folder throws at once
 * (nothing is written) and is recorded in `hits`, so a leak is caught in the test that makes it, also when the code in between
 * swallows the error or removes its own scratch again (a `.part` folder that is gone by the end of the run). Reads pass.
 * It watches the calls of the process it is installed in and nothing else: the user's own studio, which works in that folder
 * while tests run, is another process and is never refused, and neither a child process a test starts (an archive tool) nor a
 * write by native code is seen. Patched once per worker; a call costs one prefix check.
 * The setup file `engines-untouched-setup.ts` installs it over the real folder in every Node test worker.
 * {@link denySpawns} is its other half: a call that would start a program naming the real ComfyUI home (its Python, its launcher,
 * a working folder inside it) throws and is recorded the same way, so a test studio that reaches the user's engine fails at the start.
 */
import childProcess from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { mainTreeOf } from '../../apps/server/src/main-tree.ts';

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** The engines folder of the repository at `root`: its main tree's, where the installed engines live. */
export const enginesFolderOf = (root: string): string => resolve(mainTreeOf(root), 'engines');

/** The ComfyUI home of the repository at `root`: its main tree's `engines/comfy`, the user's own engine (the builds beside it, `comfy-v…`, share its prefix). */
export const comfyHomeOf = (root: string): string => resolve(enginesFolderOf(root), 'comfy');

/** What a guarded call looks at: the arguments that name a place it makes or changes (the others it only reads). */
const WRITES: Readonly<Record<string, readonly number[]>> = {
  mkdir: [0],
  mkdtemp: [0],
  writeFile: [0],
  appendFile: [0],
  truncate: [0],
  rename: [0, 1],
  copyFile: [1],
  cp: [1],
  rm: [0],
  rmdir: [0],
  unlink: [0],
  symlink: [1],
  link: [1],
  createWriteStream: [0],
  open: [0],
};

/** Whether the flags of an `open` write: a letter of `w`, `a` or a `+` in a string, or the write bits of a number. */
const writesFlags = (flags: unknown): boolean =>
  typeof flags === 'string'
    ? /[wa+]/.test(flags)
    : typeof flags === 'number'
      ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT)) !== 0
      : false;

/** The path a call argument names, or undefined when it names none (a file descriptor, a handle). */
const pathOf = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  if (value instanceof URL) return value.protocol === 'file:' ? fileURLToPath(value) : undefined;
  if (Buffer.isBuffer(value)) return value.toString();
  return undefined;
};

/** A path already in its plain absolute form (a drive or a root, no `..`, `.` or doubled separator): it needs no resolving. */
const PLAIN_ABSOLUTE = /^(?:[a-z]:)?\/(?!.*(?:\/\.{1,2}(?:\/|$)|\/\/))/i;

/**
 * The comparison form of a path: lower-cased with `/` as the separator (Windows paths are not case-sensitive). A plain absolute
 * path, which is what a studio's calls carry, costs one replace and one match; only a relative or untidy one is resolved.
 */
const keyOf = (path: string): string => {
  const slashed = path.split('\\').join('/').toLowerCase();
  return PLAIN_ABSOLUTE.test(slashed) ? slashed : resolve(path).split('\\').join('/').toLowerCase();
};

const isInside = (folders: readonly string[], value: unknown): boolean => {
  const path = pathOf(value);
  if (path === undefined) return false;
  const key = keyOf(path);
  return folders.some((folder) => key === folder || key.startsWith(`${folder}/`));
};

/** What {@link denyWrites} and {@link denySpawns} return. */
export interface EnginesGuard {
  /** Every refused call: `<call> <path>`, in order. */
  readonly hits: string[];
  /** Puts the original calls back. */
  readonly restore: () => void;
}

/** The `child_process` calls that start a program. */
const SPAWN_CALLS = [
  'spawn',
  'spawnSync',
  'execFile',
  'execFileSync',
  'fork',
  'exec',
  'execSync',
] as const;

/** Every text a spawn call names: the program or script, each argument, the shell line, and the working folder of its options. */
const spawnNames = (args: readonly unknown[]): string[] => {
  const named = (value: unknown): string[] => {
    const text = pathOf(value);
    return text === undefined ? [] : [text];
  };
  return args.flatMap((arg): string[] => {
    if (pathOf(arg) !== undefined) return named(arg);
    if (Array.isArray(arg)) return arg.flatMap(named);
    return typeof arg === 'object' && arg !== null ? named((arg as { cwd?: unknown }).cwd) : [];
  });
};

/**
 * Makes every `child_process` call that names a path inside one of `folders` (as its program, an argument, a shell line or its
 * working folder) throw. Returns what was refused and the way back; a call that names none starts as it always did.
 */
export const denySpawns = (folders: readonly string[]): EnginesGuard => {
  const keys = folders.map(keyOf);
  const hits: string[] = [];
  const saved: (() => void)[] = [];
  const guard = (name: string, original: Method): Method =>
    function refusing(this: unknown, ...args: unknown[]) {
      const named = spawnNames(args).find((text) => {
        const key = text.split('\\').join('/').toLowerCase();
        return keys.some((folder) => key.includes(folder));
      });
      if (named === undefined) return original.apply(this, args);
      hits.push(`${name} ${named}`);
      throw new Error(
        `a test started a program in the studio's real engine (${name} ${named}): give its studio an engine home in its own temporary folder`,
      );
    };
  const table = childProcess as unknown as Record<string, unknown>;
  for (const name of SPAWN_CALLS) {
    const original = table[name] as Method | undefined;
    if (typeof original !== 'function') continue;
    const wrapped = guard(name, original);
    // what `util.promisify` reads from the call (the shape of its answer, its own promise-returning twin) goes with it, the twin guarded too
    for (const symbol of Object.getOwnPropertySymbols(original)) {
      const descriptor = Object.getOwnPropertyDescriptor(original, symbol);
      if (descriptor === undefined) continue;
      const twin = descriptor.value as unknown;
      Object.defineProperty(wrapped, symbol, {
        ...descriptor,
        ...(symbol === promisify.custom && typeof twin === 'function'
          ? { value: guard(name, twin as Method) }
          : {}),
      });
    }
    table[name] = wrapped;
    saved.push(() => {
      table[name] = original;
    });
  }
  syncBuiltinESMExports();
  return {
    hits,
    restore: () => {
      for (const undo of saved.splice(0).reverse()) undo();
      syncBuiltinESMExports();
    },
  };
};

/**
 * Makes every call that would write inside one of `folders` throw. Returns what was refused and the way back; a second
 * installation stacks on the first, and each restores what it found.
 */
export const denyWrites = (folders: readonly string[]): EnginesGuard => {
  const guarded = folders.map(keyOf);
  const hits: string[] = [];
  const saved: (() => void)[] = [];
  const refusalOf = (name: string, args: readonly unknown[]): Error | undefined => {
    const at = WRITES[name] ?? [];
    if (name === 'open' && !writesFlags(args[1])) return undefined;
    const named = at.map((index) => args[index]).find((value) => isInside(guarded, value));
    if (named === undefined) return undefined;
    const text = `${name} ${String(pathOf(named))}`;
    hits.push(text);
    return new Error(
      `a test wrote into the studio's real engines folder (${text}): give its studio an engines root in its own temporary folder`,
    );
  };
  const wrap = (
    holder: Record<string, unknown>,
    name: string,
    key: string,
    asPromise = false,
  ): void => {
    const original = holder[key] as Method | undefined;
    if (typeof original !== 'function') return;
    // a promise call refuses as a rejection, as its own failures arrive; a sync call throws
    holder[key] = function guard(this: unknown, ...args: unknown[]) {
      const refusal = refusalOf(name, args);
      if (refusal === undefined) return original.apply(this, args);
      if (asPromise) return Promise.reject(refusal);
      throw refusal;
    };
    saved.push(() => {
      holder[key] = original;
    });
  };
  const table = fs as unknown as Record<string, unknown>;
  const promises = fsp as unknown as Record<string, unknown>;
  for (const name of Object.keys(WRITES)) {
    wrap(table, name, `${name}Sync`);
    wrap(table, name, name);
    wrap(promises, name, name, true);
  }
  syncBuiltinESMExports();
  return {
    hits,
    restore: () => {
      for (const undo of saved.splice(0).reverse()) undo();
      syncBuiltinESMExports();
    },
  };
};
