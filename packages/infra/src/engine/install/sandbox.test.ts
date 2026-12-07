import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeSandbox } from './fake-machine.ts';

describe('the installer tests’ sandbox', () => {
  it('lives in one engine-install-* folder of the temp dir and is gone after cleanup', async () => {
    const box = makeSandbox();
    expect(dirname(box.root)).toBe(tmpdir());
    expect(basename(box.root)).toMatch(/^engine-install-/);
    expect(existsSync(box.resources)).toBe(true);

    await box.cleanup();

    expect(existsSync(box.root)).toBe(false);
    await expect(box.cleanup()).resolves.toBeUndefined(); // a second cleanup is harmless
  });
});
