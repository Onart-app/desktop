import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeInstall, fakeNodeListCapture, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';
import { NODE_LIST_FILE, readNodeList } from './node-list.ts';

import type { Sandbox } from './fake-machine.ts';
import type { CaptureNodeList } from './node-list.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

const noteOf = (events: readonly { line?: string }[]): string =>
  events.map((event) => event.line ?? '').join('\n');

describe('the node-list step', () => {
  it('writes the engine’s whole list into the home, and the home’s reader serves it once the record names the install', async () => {
    const { options } = fakeInstall(box);
    expect(await readNodeList(box.home)).toBeUndefined(); // nothing yet: the app’s own list serves

    await installEngine(options);

    const list = await readNodeList(box.home);
    expect(list?.info.classes).toEqual(['KSampler', 'UnetLoaderGGUF']);
    expect(Object.keys(list?.info.specs ?? {})).toEqual(list?.info.classes); // every class has its spec, not the allow-listed few
  });

  it('is skipped on a re-run that changed nothing, and runs again when the lock moved', async () => {
    await installEngine(fakeInstall(box).options);
    let asked = 0;
    const counting: CaptureNodeList = (request) => {
      asked += 1;
      return fakeNodeListCapture(request);
    };

    await installEngine(fakeInstall(box, {}, { captureNodeList: counting }).options);
    expect(asked).toBe(0);

    const lock = join(box.resources, 'requirements.lock');
    writeFileSync(lock, `# lock v2\n${readFileSync(lock, 'utf8')}`);
    await installEngine(fakeInstall(box, {}, { captureNodeList: counting }).options);
    expect(asked).toBe(1);
    const older = JSON.parse(readFileSync(join(box.home, NODE_LIST_FILE), 'utf8')) as {
      lockSha256: string;
    };
    expect(older.lockSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await readNodeList(box.home)).toBeDefined();
  });

  it('never fails the install: a capture that fails leaves a note and no list', async () => {
    const failing: CaptureNodeList = () => Promise.reject(new Error('launch.py exited with 1'));
    const { options, events } = fakeInstall(box, {}, { captureNodeList: failing });

    const outcome = await installEngine(options);

    expect(outcome.steps.find((step) => step.id === 'node-list')?.state).toBe('skipped');
    expect(outcome.steps.find((step) => step.id === 'record')?.state).toBe('done');
    expect(noteOf(events)).toContain('no node list was captured (launch.py exited with 1)');
    expect(existsSync(join(box.home, NODE_LIST_FILE))).toBe(false);
    expect(await readNodeList(box.home)).toBeUndefined();
  });

  it('lets the engine start on the system drive only where the install keeps no guard of it', async () => {
    const asked: boolean[] = [];
    const counting: CaptureNodeList = (request) => {
      asked.push(request.allowSystemDrive);
      return fakeNodeListCapture(request);
    };
    await installEngine(fakeInstall(box, {}, { captureNodeList: counting }).options);
    rmSync(join(box.home, NODE_LIST_FILE));
    await installEngine(
      fakeInstall(box, {}, { captureNodeList: counting, guardSystemDrive: false }).options,
    );

    expect(asked).toEqual([false, true]);
  });

  it('ends a cancelled install instead of noting the failure', async () => {
    const abort = new AbortController();
    const cancelling: CaptureNodeList = () => {
      abort.abort();
      return Promise.reject(new Error('cancelled'));
    };
    const { options } = fakeInstall(box, {}, { captureNodeList: cancelling, signal: abort.signal });

    const error = await installEngine(options).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('CANCELLED');
  });

  it('is not served for another install than the one recorded', async () => {
    await installEngine(fakeInstall(box).options);
    const file = join(box.home, NODE_LIST_FILE);
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { commit: string };

    writeFileSync(file, JSON.stringify({ ...kept, commit: 'f'.repeat(40) }));

    expect(await readNodeList(box.home)).toBeUndefined(); // an engine rolled back or updated brings its own list

    writeFileSync(file, '{ not json');
    expect(await readNodeList(box.home)).toBeUndefined();
  });
});
