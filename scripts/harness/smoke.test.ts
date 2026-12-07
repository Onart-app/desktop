import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runSmoke } from './smoke.ts';

let root: string;
let exitBefore: typeof process.exitCode;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'harness-smoke-'));
  exitBefore = process.exitCode;
});
afterEach(() => {
  process.exitCode = exitBefore;
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const setupOf = (keepOnSuccess?: boolean) => ({
  port: undefined,
  defaultPort: 9396,
  dataDir: join(root, 'data'),
  quiet: true,
  ...(keepOnSuccess === undefined ? {} : { keepOnSuccess }),
});

describe('runSmoke data folder', () => {
  it('is gone after a successful run, and stays when the run asks to keep it', async () => {
    await runSmoke('t', setupOf(), () => Promise.resolve());
    expect(existsSync(join(root, 'data'))).toBe(false);
    await runSmoke('t', setupOf(true), () => Promise.resolve());
    expect(existsSync(join(root, 'data', 'config.json'))).toBe(true);
  });
});
