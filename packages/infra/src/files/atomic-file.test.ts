import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeAtomic } from './atomic-file.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-atomic-file-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('writeAtomic', () => {
  it('retries a rename that fails busy once, then lands the file and leaves no .part behind', async () => {
    let calls = 0;
    const busyOnce = async (from: string, to: string): Promise<void> => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      }
      await rename(from, to);
    };

    await writeAtomic(join(dir, 'a', 'record.json'), '{"ok":true}', {
      rename: busyOnce,
      pause: () => Promise.resolve(),
    });

    expect(calls).toBe(2);
    expect(readFileSync(join(dir, 'a', 'record.json'), 'utf8')).toBe('{"ok":true}');
    expect(readdirSync(join(dir, 'a'))).toEqual(['record.json']);
  });

  it('refuses with INTERNAL on a rename error that is not busy, removing the temp name', async () => {
    const denied = (): Promise<void> =>
      Promise.reject(Object.assign(new Error('no'), { code: 'ENOSPC' }));

    await expect(
      writeAtomic(join(dir, 'record.json'), 'x', { rename: denied }),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(readdirSync(dir)).toEqual([]);
  });
});
