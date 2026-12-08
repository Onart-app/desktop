import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OWNED_FOLDER_FILE } from '../../files/owned-folder.ts';
import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

describe('installEngine: the engines root', () => {
  it('is marked when the install makes it, and left unmarked when it was there', async () => {
    const fresh = join(box.root, 'new-engines');
    const there = join(box.root, 'old-engines');
    mkdirSync(there);

    await installEngine(fakeInstall(box, {}, { home: join(fresh, 'comfy') }).options);
    await installEngine(fakeInstall(box, {}, { home: join(there, 'comfy') }).options);

    expect(readdirSync(fresh)).toContain(OWNED_FOLDER_FILE);
    expect(readdirSync(there)).not.toContain(OWNED_FOLDER_FILE);
  });
});
