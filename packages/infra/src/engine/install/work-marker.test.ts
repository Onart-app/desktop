import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { removeEngineBuild } from './clear-home.ts';
import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';
import { isWorkFolder, WORK_MARKER } from './work-marker.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

/** An aside install that is cancelled once its `checkout` step starts: the folder is left as a crash leaves it. */
const stopHalfWay = async (): Promise<void> => {
  const controller = new AbortController();
  const { options } = fakeInstall(box, {}, { aside: true, signal: controller.signal });
  const onStep = options.onStep;
  await expect(
    installEngine({
      ...options,
      onStep: (event) => {
        onStep?.(event);
        if (event.step === 'checkout' && event.state === 'running') controller.abort();
      },
    }),
  ).rejects.toMatchObject({ code: 'CANCELLED' });
};

describe('an aside build stopped half-way', () => {
  it('is marked as ours from its first write, and removed whole with nothing else touched', async () => {
    mkdirSync(join(box.root, 'comfy-his'), { recursive: true });
    writeFileSync(join(box.root, 'comfy-his', 'notes.txt'), 'his');
    await stopHalfWay();

    expect(existsSync(join(box.home, WORK_MARKER))).toBe(true);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    expect(await isWorkFolder(box.home)).toBe(true);

    expect(await removeEngineBuild(box.home, box.resources)).toEqual({ files: 0, bytes: 0 });
    expect(existsSync(box.home)).toBe(false);
    expect(existsSync(join(box.root, 'comfy-his', 'notes.txt'))).toBe(true);
  });

  it('loses the mark when its install record lands, and is a build then, not a work folder', async () => {
    await installEngine(fakeInstall(box, {}, { aside: true }).options);

    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
    expect(existsSync(join(box.home, WORK_MARKER))).toBe(false);
    expect(await isWorkFolder(box.home)).toBe(false);
  });

  it('is never a work folder without our mark: a folder he made stays untouched', async () => {
    const his = join(box.root, 'comfy-v9');
    mkdirSync(join(his, '.venv'), { recursive: true });
    writeFileSync(join(his, '.venv', 'pyvenv.cfg'), 'his');

    expect(await removeEngineBuild(his, box.resources)).toBeUndefined();
    expect(existsSync(join(his, '.venv', 'pyvenv.cfg'))).toBe(true);
  });

  it('is not a work folder when its mark cannot be read', async () => {
    const odd = join(box.root, 'comfy-v8');
    mkdirSync(odd, { recursive: true });
    writeFileSync(join(odd, WORK_MARKER), 'not json');
    expect(await isWorkFolder(odd)).toBe(false);
  });
});
