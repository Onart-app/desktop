import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LOG_ROTATE_BYTES } from '@onart/infra';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CONSOLE_LOG_ENV, keepConsoleLog } from './console-log.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'console-log-'));
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the studio console log while the server runs', () => {
  it('moves what the launcher pointed the console at to its older generation past the bound, keeping every byte, and hands the variable to no child', async () => {
    const file = join(dir, 'logs', 'server-console.log');
    mkdirSync(join(dir, 'logs'));
    const text = 'x'.repeat(LOG_ROTATE_BYTES + 10);
    writeFileSync(file, text);
    const env: Record<string, string | undefined> = { [CONSOLE_LOG_ENV]: file };

    keepConsoleLog(env);
    expect(env[CONSOLE_LOG_ENV]).toBeUndefined();

    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => statSync(file).size === 0, 'the console log emptied');
    expect(readFileSync(join(dir, 'logs', 'server-console.1.log'), 'utf8')).toBe(text);
  });

  it('watches nothing when the server was not started by the launcher', () => {
    const env: Record<string, string | undefined> = {};
    keepConsoleLog(env);
    expect(vi.getTimerCount()).toBe(0);
  });
});
