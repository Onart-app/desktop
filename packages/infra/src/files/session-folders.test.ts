import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSessionFolders } from './session-folders.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-session-folders-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the anonymous session’s folders', () => {
  it('removes every entry under <data>/anonymous and nothing beside it; a link inside is unlinked, its target kept', async () => {
    const data = join(dir, 'data');
    const outside = join(dir, 'outside');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'keep.png'), 'the user’s');
    const folders = makeSessionFolders(data);
    const frames = folders.framesRoot('wsp_aaaaaaaaaa');
    mkdirSync(frames, { recursive: true });
    writeFileSync(join(frames, 'a.png'), 'session');
    symlinkSync(outside, join(data, 'anonymous', 'link'), 'junction');
    writeFileSync(join(data, 'studio.db'), 'kept');

    expect(await folders.removeAll()).toBe(2);

    expect(existsSync(join(data, 'anonymous', 'wsp_aaaaaaaaaa'))).toBe(false);
    expect(existsSync(join(data, 'anonymous', 'link'))).toBe(false);
    expect(existsSync(join(outside, 'keep.png'))).toBe(true);
    expect(existsSync(join(data, 'studio.db'))).toBe(true);
    expect(await folders.removeAll()).toBe(0);
  });

  it('refuses a data dir whose anonymous folder is a link elsewhere, removing nothing there', async () => {
    const data = join(dir, 'data');
    const elsewhere = join(dir, 'elsewhere');
    mkdirSync(elsewhere, { recursive: true });
    mkdirSync(data, { recursive: true });
    writeFileSync(join(elsewhere, 'keep.png'), 'the user’s');
    symlinkSync(elsewhere, join(data, 'anonymous'), 'junction');

    await expect(makeSessionFolders(data).removeAll()).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(existsSync(join(elsewhere, 'keep.png'))).toBe(true);
  });
});
