import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';

import { DEFAULT_TORCH_BUILD, TORCH_BUILD_IDS } from '@onart/contracts';

import { writeAtomic } from '../../files/atomic-file.ts';
import { parseRecord } from './helpers.ts';

import type { TorchBuild } from '@onart/contracts';

/** sha256 of the lock with LF line endings, or of nothing when there is no lock. */
export const lockSha256 = async (lockFile: string): Promise<string> => {
  const text = await readFile(lockFile, 'utf8').catch(() => '');
  return createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex');
};

/** `<home>\install.json` as an object, or undefined when it is missing or not an object. */
export const readInstallRecord = async (
  file: string,
): Promise<Record<string, unknown> | undefined> => {
  const text = await readFile(file, 'utf8').catch(() => undefined);
  return text === undefined ? undefined : parseRecord(text.replace(/^\uFEFF/, ''));
};

/** Removes the record: from here on the environment is not known to be consistent. */
export const removeInstallRecord = (file: string): Promise<void> => rm(file, { force: true });

/**
 * Writes the record atomically (temp file in the same folder, then rename), so a studio that
 * reads it at the same moment, or dies in the middle, never sees half a file.
 */
export const writeInstallRecord = (
  file: string,
  record: Readonly<Record<string, unknown>>,
): Promise<void> => writeAtomic(file, `${JSON.stringify(record, null, 2)}\n`);

/**
 * The torch build a record names (`torch.build`); a record that names none, or one this build does not know, is the engine as
 * it was before the builds were told apart: `cu130`.
 */
export const recordedBuild = (
  record: Readonly<Record<string, unknown>> | undefined,
): TorchBuild => {
  const torch = record?.torch;
  const named: unknown =
    typeof torch === 'object' && torch !== null && 'build' in torch ? torch.build : undefined;
  return TORCH_BUILD_IDS.find((build) => build === named) ?? DEFAULT_TORCH_BUILD;
};

/**
 * Whether the record names this torch build, this ComfyUI commit and this lock: the venv it describes needs no `uv pip sync`
 * and a source added beside it leaves it valid.
 */
export const recordNames = (
  record: Readonly<Record<string, unknown>> | undefined,
  now: { readonly build: TorchBuild; readonly commit: string; readonly lock: string },
): boolean =>
  recordedBuild(record) === now.build &&
  recordHas(record, ['lock', 'sha256'], now.lock) &&
  recordHas(record, ['comfyui', 'commit'], now.commit);

/** True when following `path` through nested objects of `record` ends at `expected`. */
export const recordHas = (
  record: Readonly<Record<string, unknown>> | undefined,
  path: readonly string[],
  expected: unknown,
): boolean => {
  let cursor: unknown = record;
  for (const key of path) {
    if (typeof cursor !== 'object' || cursor === null) return false;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor === expected;
};
