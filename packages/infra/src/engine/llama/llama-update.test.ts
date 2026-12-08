import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { VC_RUNTIME_FILES } from '../install/vc-runtime.ts';
import { makeDirectActFiles } from '../../models/direct-act-files.ts';
import { makeZip } from '../../template-catalog/make-zip.ts';
import { makeFakeLlamaRelease } from './fake-llama-release.ts';
import {
  asideLlamaFolder,
  buildLlamaAside,
  removeLlamaBuild,
  sweepLlamaWork,
} from './llama-update.ts';
import { unpackZip } from './zip-archive.ts';

import type { FakeReleaseMode } from './fake-llama-release.ts';
import type { LlamaProbe, LlamaStepEvent } from './llama-update.ts';

let dir: string;
let mode: FakeReleaseMode;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'llama-update-'));
  mode = 'ok';
  // the folder in use: build 11620, as the world's stub says it (its text is its build)
  mkdirSync(join(dir, 'llama'));
  writeFileSync(join(dir, 'llama', 'llama-server.exe'), '11620');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const release = () => makeFakeLlamaRelease(12327, () => mode);

/** The stand-in for `--version` and `--help`: the unpacked file's text is its build. */
const probe: LlamaProbe = async (exe) => ({
  build: Number.parseInt(await readFile(exe, 'utf8'), 10),
  options: true,
});

/** The file source over the fake release: the chain's own downloader, with no retry. */
const filesOver = (fetcher: typeof fetch) =>
  makeDirectActFiles({ fetch: fetcher, maxAttempts: 1, retryBaseMs: 1 });

const build = (
  options: {
    signal?: AbortSignal;
    steps?: LlamaStepEvent[];
    probeOf?: LlamaProbe;
    /** Called when the download asks for a zip. */
    onRequest?: () => void;
    vcDir?: string;
    systemDir?: string;
  } = {},
) => {
  const fake = release();
  return buildLlamaAside({
    enginesDir: dir,
    pin: fake.pin,
    inUse: 11620,
    files: filesOver((input, init) => {
      options.onRequest?.();
      return fake.fetch(input, init);
    }),
    probe: options.probeOf ?? probe,
    signal: options.signal,
    vcDir: options.vcDir,
    systemDir: options.systemDir,
    onStep: (event) => options.steps?.push(event),
  });
};

/** The bundled runtime folder and a fake system folder (holding the runtime or not), in the test's scratch folder. */
const runtimeFolders = (systemHasRuntime: boolean): { vcDir: string; systemDir: string } => {
  const vcDir = join(dir, '.vc');
  const systemDir = join(dir, '.system32');
  mkdirSync(vcDir);
  mkdirSync(systemDir);
  for (const name of VC_RUNTIME_FILES) writeFileSync(join(vcDir, name), name);
  if (systemHasRuntime) writeFileSync(join(systemDir, 'msvcp140.dll'), 'system');
  return { vcDir, systemDir };
};

const failureOf = async (run: Promise<unknown>): Promise<AppError> => {
  const error = await run.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

describe('building the pinned llama.cpp beside the folder in use', () => {
  it('fetches both zips, unpacks them flat, checks the server, names the folder by its build and leaves the folder in use alone', async () => {
    const steps: LlamaStepEvent[] = [];
    const built = await build({ steps });

    expect(built.folder).toBe(asideLlamaFolder(dir, 12327));
    expect(readdirSync(built.folder).sort()).toEqual([
      '.onart-llama.json',
      'cudart64_12.dll',
      'ggml.dll',
      'llama-server.exe',
    ]);
    expect(steps.map((step) => step.step)).toEqual(
      expect.arrayContaining(['download', 'unpack', 'check']),
    );
    // nothing else is left beside it (the zips and the work folder are gone), and the folder in use is as it was
    expect(readdirSync(dir).sort()).toEqual(['llama', 'llama-b12327']);
    expect(readFileSync(join(dir, 'llama', 'llama-server.exe'), 'utf8')).toBe('11620');
  });

  it('reports the download as bytes of the pinned total, never falling, ending whole', async () => {
    const steps: LlamaStepEvent[] = [];
    const fake = release();
    await buildLlamaAside({
      enginesDir: dir,
      pin: fake.pin,
      inUse: 11620,
      files: filesOver(fake.fetch),
      probe,
      noteEveryBytes: 1,
      onStep: (event) => steps.push(event),
    });
    const sizes = fake.pin.assets.reduce((sum, asset) => sum + asset.size, 0);
    const done = steps.flatMap((step) => (step.bytes === undefined ? [] : [step.bytes.done]));

    expect(steps.every((step) => step.bytes === undefined || step.bytes.total === sizes)).toBe(
      true,
    );
    expect(done).toEqual([...done].sort((a, b) => a - b));
    expect(done.at(-1)).toBe(sizes);
  });

  it('puts the three runtime DLLs beside llama-server.exe on a PC without the runtime, and none on a PC that has it', async () => {
    const lacking = await build(runtimeFolders(false));
    expect(readdirSync(lacking.folder)).toEqual(expect.arrayContaining([...VC_RUNTIME_FILES]));
    rmSync(lacking.folder, { recursive: true });
    rmSync(join(dir, '.vc'), { recursive: true });
    rmSync(join(dir, '.system32'), { recursive: true });

    const having = await build(runtimeFolders(true));
    expect(readdirSync(having.folder)).not.toContain('msvcp140.dll');
    expect(readdirSync(join(dir, '.system32'))).toEqual(['msvcp140.dll']);
  });

  it('switches the folders: the new build is `llama`, the old one stays once as its build’s folder, an older kept one of ours goes', async () => {
    mkdirSync(join(dir, 'llama-b11000'));
    writeFileSync(join(dir, 'llama-b11000', '.onart-llama.json'), '{"build":11000}');
    mkdirSync(join(dir, 'llama-b9999')); // made by hand: never ours to remove

    await (await build()).switchIn();

    expect(readFileSync(join(dir, 'llama', 'llama-server.exe'), 'utf8')).toBe('12327');
    expect(readFileSync(join(dir, 'llama-b11620', 'llama-server.exe'), 'utf8')).toBe('11620');
    expect(readdirSync(dir).sort()).toEqual(['llama', 'llama-b11620', 'llama-b9999']);
  });

  it('keeps the built folder when the build in use is the pinned one (a retry): the one in use is kept under another name', async () => {
    const fake = release();
    const built = await buildLlamaAside({
      enginesDir: dir,
      pin: fake.pin,
      inUse: 12327,
      files: filesOver(fake.fetch),
      probe,
      onStep: () => undefined,
    });

    await built.switchIn();

    expect(readFileSync(join(dir, 'llama', 'llama-server.exe'), 'utf8')).toBe('12327');
    expect(readFileSync(join(dir, 'llama-b12327-2', 'llama-server.exe'), 'utf8')).toBe('11620');
  });

  it.runIf(process.platform === 'win32')(
    'puts everything back when a file of the folder in use is held, and says the folder is blocked',
    async () => {
      const built = await build();
      const held = await open(join(dir, 'llama', 'llama-server.exe'), 'r'); // a running server holds its exe

      try {
        const error = await failureOf(built.switchIn());
        expect(error.code).toBe('ENGINE_FAILED');
        expect(error.details).toMatchObject({ why: 'blocked' });
      } finally {
        await held.close();
      }
      expect(readFileSync(join(dir, 'llama', 'llama-server.exe'), 'utf8')).toBe('11620');
      expect(readdirSync(dir).sort()).toEqual(['llama', 'llama-b12327']); // the built folder waits for the next try
      await built.switchIn(); // which then goes through, from the built folder as it stands
      expect(readFileSync(join(dir, 'llama', 'llama-server.exe'), 'utf8')).toBe('12327');
    },
  );

  it('refuses a zip that is not the pinned file, leaves the folder in use and nothing built', async () => {
    mode = 'supply';
    const error = await failureOf(build());

    expect(error.details).toMatchObject({ why: 'supply' });
    expect(readdirSync(dir)).toEqual(['llama']);
    expect(readFileSync(join(dir, 'llama', 'llama-server.exe'), 'utf8')).toBe('11620');
  });

  it('says the network failed when the server does not answer', async () => {
    mode = 'network';
    expect((await failureOf(build())).details).toMatchObject({ why: 'network' });
    expect(readdirSync(dir)).toEqual(['llama']);
  });

  it('is cancelled by its signal while a download is held, and removes what it fetched', async () => {
    mode = 'hold';
    const abort = new AbortController();
    let reached!: () => void;
    const requested = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const running = build({ signal: abort.signal, onRequest: reached });
    await requested; // the held body is under way
    abort.abort();

    expect((await failureOf(running)).code).toBe('CANCELLED');
    expect(readdirSync(dir)).toEqual(['llama']);
  });

  it('refuses a server that is not the pinned build, before anything is named', async () => {
    const error = await failureOf(
      build({ probeOf: () => Promise.resolve({ build: 11999, options: true }) }),
    );

    expect(error.details).toMatchObject({ why: 'supply' });
    expect(readdirSync(dir)).toEqual(['llama']);
  });
});

describe('removing an old llama.cpp build', () => {
  it('removes a build this studio unpacked and leaves a folder with no marker, and the build in use', async () => {
    mkdirSync(join(dir, 'llama-b11000'));
    writeFileSync(join(dir, 'llama-b11000', '.onart-llama.json'), '{"build":11000}\n');
    mkdirSync(join(dir, 'llama-b10000'));
    writeFileSync(join(dir, 'llama-b10000', 'llama-server.exe'), 'his');

    expect(await removeLlamaBuild(join(dir, 'llama-b11000'))).toEqual({ files: 0, bytes: 0 });
    expect(await removeLlamaBuild(join(dir, 'llama-b10000'))).toBeUndefined();
    expect(await removeLlamaBuild(join(dir, 'llama'))).toBeUndefined();

    expect(readdirSync(dir).sort()).toEqual(['llama', 'llama-b10000']);
  });

  it('removes the files its unpack wrote one by one, so a file of his stays in its folder and is named', async () => {
    const built = await build();
    const old = join(dir, 'llama-b12327');
    writeFileSync(join(old, 'my-notes.txt'), 'mine');
    mkdirSync(join(old, 'mine'));
    writeFileSync(join(old, 'mine', 'preset.ini'), 'abc');

    const left = await removeLlamaBuild(built.folder);

    expect(left).toEqual({ files: 2, bytes: 7 });
    expect(readdirSync(old).sort()).toEqual(['mine', 'my-notes.txt']);
    expect(await removeLlamaBuild(old)).toBeUndefined(); // no marker now: no longer a build of ours
  });

  it('hands the folder the build in use was renamed to, and sweeps only the work folders a crash left', async () => {
    const built = await build();
    mkdirSync(join(dir, 'llama-b13000.part'));
    mkdirSync(join(dir, 'llama-b13000'));
    writeFileSync(join(dir, 'llama-b13000', 'x'), 'his');

    const previous = await built.switchIn();
    const swept = await sweepLlamaWork(dir);

    expect(previous).toBe(join(dir, 'llama-b11620'));
    expect(swept).toBe(1);
    expect(readdirSync(dir).sort()).toEqual(['llama', 'llama-b11620', 'llama-b13000']);
  });
});

describe('unpacking a zip', () => {
  it('refuses an entry that leaves its folder or repeats a name, before any file is written', async () => {
    const zip = join(dir, 'evil.zip');
    writeFileSync(zip, makeZip({ 'ok.dll': 'x', '../escape.dll': 'x' }));
    const into = join(dir, 'tree');

    const error = await failureOf(unpackZip(zip, into, new Set()));

    expect(error.details).toMatchObject({ why: 'supply' });
    expect(readdirSync(dir).sort()).toEqual(['evil.zip', 'llama']);

    writeFileSync(zip, makeZip({ 'a.dll': 'x' }));
    const taken = new Set<string>();
    await unpackZip(zip, into, taken);
    expect((await failureOf(unpackZip(zip, join(dir, 'tree2'), taken))).details).toMatchObject({
      why: 'supply',
    });
  });
});
