import { execFile } from 'node:child_process';
import { dirname } from 'node:path';
import { stat } from 'node:fs/promises';

/** `llama-server --version` and `--help` answer at once; one that does not is ended. */
const PRINT_TIMEOUT_MS = 15_000;
/** The help is about 100 KB; a print larger than this is no help. */
const PRINT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * The build number in the text of `llama-server --version` (`version: 0.6.0-dev (build 11620, commit 21a19cd3b)`; older builds print
 * `version: 11620 (21a19cd3b)`), or `undefined` when the text names none.
 */
export function parseLlamaBuild(text: string): number | undefined {
  const match = /build\s+(\d+)/.exec(text) ?? /version:\s*(\d+)\b/.exec(text);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

/** Runs `llama-server --version` and returns what it printed (both streams). */
export type RunLlamaVersion = (exe: string) => Promise<string>;

/** Runs `llama-server <args>` for a print: no card (the print loads no model and needs none), hidden, ended after the timeout. */
const printOf =
  (args: readonly string[]): RunLlamaVersion =>
  (exe) =>
    new Promise((resolve, reject) => {
      execFile(
        exe,
        [...args],
        {
          cwd: dirname(exe),
          windowsHide: true,
          timeout: PRINT_TIMEOUT_MS,
          maxBuffer: PRINT_MAX_BYTES,
          env: { ...process.env, CUDA_VISIBLE_DEVICES: '-1' },
        },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve(`${stdout}\n${stderr}`);
          } else {
            reject(new Error(error.message, { cause: error }));
          }
        },
      );
    });

/** The real `--version` print. */
const runLlamaVersion: RunLlamaVersion = printOf(['--version']);

/** The real `--help` print: the usage with every option's names, which the studio checks the extra start flags against. */
export const runLlamaHelp: RunLlamaVersion = printOf(['--help']);

/** What makes the exe the same file again: a replaced engine changes it. */
const identityOf = async (exe: string): Promise<string | undefined> => {
  const stats = await stat(exe, { bigint: true }).catch(() => undefined);
  return stats === undefined ? undefined : `${String(stats.size)}:${String(stats.mtimeNs)}`;
};

/**
 * Reads something of the llama-server at `exe` once per identity of the file (its size and time), so a replaced engine is read
 * again and nothing else is. Never rejects; a missing exe, or a `read` that fails, is `undefined` (and is tried again next time).
 */
export function makeReadOncePerFile<T>(
  exe: string,
  read: (exe: string) => Promise<T | undefined>,
): () => Promise<T | undefined> {
  let kept: { identity: string; value: Promise<T | undefined> } | undefined;
  return async () => {
    const identity = await identityOf(exe);
    if (identity === undefined) {
      return undefined;
    }
    if (kept?.identity !== identity) {
      kept = {
        identity,
        value: read(exe).catch(
          () => undefined, // an exe that will not print says nothing; what is unknown is not guessed
        ),
      };
    }
    return kept.value;
  };
}

/** What {@link makeLlamaBuildReader} is built from. */
export interface LlamaBuildOptions {
  /** `llama-server.exe`. */
  readonly exe: string;
  /** Runs `--version`; the real one by default. */
  readonly run?: RunLlamaVersion;
}

/**
 * Reads the build of the llama-server at `exe`: `--version` runs once per identity of the file (its size and time), so a replaced
 * engine is read again and nothing else is. Never rejects; a missing exe or a print that names no build is `undefined`.
 */
export function makeLlamaBuildReader(
  options: LlamaBuildOptions,
): () => Promise<number | undefined> {
  const run = options.run ?? runLlamaVersion;
  return makeReadOncePerFile(options.exe, async (exe) => parseLlamaBuild(await run(exe)));
}
