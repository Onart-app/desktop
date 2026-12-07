/**
 * Vitest setup file for the Node projects: every test file runs with the repository's real engines folder closed to writes
 * (`denyWrites`) and its ComfyUI home closed to a program started there (`denySpawns`), and a file that tried either fails at its
 * end even when the code in between swallowed the refusal.
 */
import { resolve } from 'node:path';

import { afterAll } from 'vitest';

import { comfyHomeOf, denySpawns, denyWrites, enginesFolderOf } from './engines-untouched.ts';

const root = resolve(import.meta.dirname, '..', '..');
const guards = [denyWrites([enginesFolderOf(root)]), denySpawns([comfyHomeOf(root)])];

afterAll(() => {
  for (const guard of guards.toReversed()) guard.restore();
  const hits = guards.flatMap((guard) => guard.hits);
  if (hits.length > 0) {
    throw new Error(`this test file used the real engines folder: ${hits.join(', ')}`);
  }
});
