import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

/**
 * The first error line PowerShell wrote: plain text, or its CLIXML form (what a
 * non-interactive PowerShell writes to a redirected stderr).
 */
export const errorText = (stderr: string): string => {
  const parts = [...stderr.matchAll(/<S S="Error">(.*?)<\/S>/g)].map((match) => match[1] ?? '');
  const text = stderr.startsWith('#< CLIXML') ? parts.join('') : stderr;
  return text.replaceAll('_x000D__x000A_', '\n').trim().split(/\r?\n/)[0] ?? '';
};

/** Runs one PowerShell script and returns its stdout; `env` adds variables the script reads (a value that must not pass through the script's text, as a path). */
export type RunPowerShell = (
  script: string,
  env?: Readonly<Record<string, string>>,
) => Promise<string>;

/**
 * How long one PowerShell call may take before it is ended. A cold start is ~0.8 s, but on a machine saturated by parallel
 * runs it took over 20 s and the launcher's `up` failed with «(null)»; the limit is only a backstop for a hung PowerShell.
 */
const TIMEOUT_MS = 45_000;

/**
 * The limit for the calls of the launcher's `down` process (`apps/server` launcher `main.ts`). The whole `down` makes up to six:
 * the recorded server's facts twice (the port it chooses, the stop target), the llama-server's two and the kill's two. The shell
 * waits for it `DOWN_TIMEOUT_MS` (120 s) = 45 s grace + 5 s kill wait + six calls at this limit + a margin. At {@link TIMEOUT_MS}
 * six calls would take 270 s, so the shell would end `down` mid-kill and leave the server running.
 */
export const KILL_TIMEOUT_MS = 10_000;

/** Why a call failed: the exit code and PowerShell's first error line; a code of `null` means the call was ended by its limit (`timeoutMs`). */
const failureText = (
  code: number | null,
  reason: string,
  timeoutMs: number = TIMEOUT_MS,
): string =>
  code === null
    ? `a PowerShell process query did not finish in ${String(timeoutMs / 1000)} s (the machine is overloaded)`
    : `a PowerShell process query failed (${String(code)}): ${reason}`;

/** The system PowerShell by full path, so a `powershell.exe` earlier on PATH never runs. */
export const powershellExe = (): string =>
  join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );

/**
 * Windows PowerShell 5.1 (always present on Windows 11; started by its full System32 path),
 * started directly with no profile
 * and the script as `-EncodedCommand` (UTF-16LE base64), so no quoting reaches a shell.
 * Output is UTF-8 (paths may be Cyrillic). About 0.8 s per call. A call is ended after `timeoutMs`
 * (e.g. {@link KILL_TIMEOUT_MS} for the launcher's `down`).
 */
export const runPowerShellWithin =
  (timeoutMs: number): RunPowerShell =>
  (script, env) =>
    new Promise((resolve, reject) => {
      const encoded = Buffer.from(
        // An explicit `exit 0`: -Command otherwise exits 1 when the last statement set $? false
        // (a caught error does); an uncaught one still ends the script with 1.
        `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ErrorActionPreference = 'Stop'\n${script}\nexit 0`,
        'utf16le',
      ).toString('base64');
      const child = spawn(
        powershellExe(),
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-EncodedCommand',
          encoded,
        ],
        {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: timeoutMs,
          ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
        },
      );
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
      child.once('error', (error) => {
        reject(new AppError('INTERNAL', 'PowerShell could not be started', { cause: error }));
      });
      child.once('close', (code) => {
        if (code === 0) {
          resolve(Buffer.concat(out).toString('utf8').trim());
          return;
        }
        const reason = errorText(Buffer.concat(err).toString('utf8'));
        reject(new AppError('INTERNAL', failureText(code, reason, timeoutMs)));
      });
    });

/** The runner every call uses unless it says otherwise: a call is ended after {@link TIMEOUT_MS}. */
export const runPowerShell: RunPowerShell = runPowerShellWithin(TIMEOUT_MS);

/**
 * A PowerShell single-quoted string literal of `value`: a quote is doubled, the typographic ones too, because PowerShell's parser
 * ends a single-quoted string at any of them (a folder named `O’Brien` would otherwise break the script).
 */
export const psString = (value: string): string => `'${value.replace(/['‘’‚‛]/g, '$&$&')}'`;
