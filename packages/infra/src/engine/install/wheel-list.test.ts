import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BUILD_CONSTRAINTS, PYTHON_VERSION, TORCH_BUILDS } from './pins.ts';
import { lockFilesProblem, PYTHON_ARCHIVE_FILE, readPythonArchive } from './wheel-list.ts';

const SHIPPED = join(import.meta.dirname, '../../../../../engines/comfy');

describe('the engine files the app ships', () => {
  it.each(Object.values(TORCH_BUILDS).map((build) => build.lock))(
    'give %s a file list whose every file its lock (or the build constraints) allows',
    async (lock) => {
      expect(await lockFilesProblem(SHIPPED, lock, BUILD_CONSTRAINTS)).toBeUndefined();
    },
  );

  it('pin the Python archive of the version the install asks uv for', async () => {
    const archive = await readPythonArchive(join(SHIPPED, PYTHON_ARCHIVE_FILE));
    expect(archive.version).toBe(PYTHON_VERSION);
    expect(archive.url).toContain(`/${archive.release}/`);
  });
});
