import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSandbox } from './fake-machine.ts';
import { lockSha256 } from './record.ts';
import { syncResourcesAtStart } from './resources.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
  cpSync(box.resources, box.home, { recursive: true });
});
afterEach(async () => {
  await box.cleanup();
});

describe('syncResourcesAtStart', () => {
  it('copies a changed launcher into the home when the lock is the installed one', async () => {
    const lock = await lockSha256(join(box.home, 'requirements.lock'));
    writeFileSync(join(box.resources, 'launch.py'), '# newer launcher\n');

    const copied = await syncResourcesAtStart(box.resources, box.home, lock);

    expect(copied).toEqual(['launch.py']);
    expect(readFileSync(join(box.home, 'launch.py'), 'utf8')).toBe('# newer launcher\n');
  });

  it("leaves the home alone when the shipped lock differs: that is the user's sync", async () => {
    const lock = await lockSha256(join(box.home, 'requirements.lock'));
    writeFileSync(join(box.resources, 'requirements.lock'), '# lock v2\n');
    writeFileSync(join(box.resources, 'launch.py'), '# newer launcher\n');

    expect(await syncResourcesAtStart(box.resources, box.home, lock)).toEqual([]);
    expect(readFileSync(join(box.home, 'launch.py'), 'utf8')).not.toBe('# newer launcher\n');
  });

  it('does nothing when the resources are the home', async () => {
    mkdirSync(box.home, { recursive: true });
    const lock = await lockSha256(join(box.home, 'requirements.lock'));

    expect(await syncResourcesAtStart(box.home, box.home, lock)).toEqual([]);
  });
});
