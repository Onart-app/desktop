import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const KEY = 'diffusion:0123456789abcdef';
const OTHER_KEY = 'vae:fedcba9876543210';

/** One chosen part as `memory.status` lists it, in the given state. */
const part = (state: string, over: Record<string, unknown> = {}) => ({
  key: KEY,
  role: 'diffusion',
  name: 'Qwen Image 2.1',
  models: ['qwen-image-2.1'],
  chosen: true,
  device: 'gpu',
  state,
  place: state === 'loaded' ? 'vram' : null,
  sizeMb: 20_000,
  sizeFrom: 'file',
  vramMb: null,
  ramMb: null,
  ...over,
});

/** The memory the studio reports, with the given parts. */
const memory = (parts: unknown[]) => ({
  at: '2026-10-24T10:00:00.000Z',
  gpu: null,
  ram: null,
  cpuLoadPct: null,
  engine: null,
  parts,
  lane: null,
  autoLoad: { diffusion: false, aux: false, llm: false },
});

const ROOM = {
  needMb: 20_000,
  freeMb: 1000,
  holders: [{ who: 'others', mb: 23_000, names: ['Photoshop'] }],
};

describe('onart load', () => {
  it.each([
    {
      name: 'follows the started parts to loaded and prints them, exit 0',
      load: () => ({ started: [KEY], refused: [] }),
      status: (call: number) => memory([part(call < 2 ? 'loading' : 'loaded')]),
      exitCode: 0,
      check: (json: Record<string, unknown>) => {
        expect(json).toMatchObject({ started: [KEY], parts: [{ state: 'loaded', place: 'vram' }] });
      },
    },
    {
      name: 'a failed part ends the wait with exit 2 and its message',
      load: () => ({ started: [KEY], refused: [] }),
      status: () =>
        memory([part('failed', { error: { code: 'ENGINE_FAILED', message: 'out of memory' } })]),
      exitCode: 2,
      check: (json: Record<string, unknown>) => {
        expect(json).toMatchObject({ error: { code: 'ENGINE_FAILED', message: /out of memory/ } });
      },
    },
    {
      name: 'a no-room refusal prints the room in the numbers, exit 2 GPU_BUSY, nothing started',
      load: () => ({
        started: [],
        refused: [
          { key: KEY, code: 'NO_ROOM', room: ROOM, message: 'needs 20000 MB, 1000 MB free' },
        ],
      }),
      status: () => memory([part('absent')]),
      exitCode: 2,
      check: (json: Record<string, unknown>) => {
        expect(json).toMatchObject({
          error: {
            code: 'GPU_BUSY',
            message: 'needs 20000 MB, 1000 MB free',
            details: {
              reason: 'no-room',
              room: { freeMb: 1000, holders: [{ names: ['Photoshop'] }] },
              refused: [{ room: { freeMb: 1000, holders: [{ names: ['Photoshop'] }] } }],
            },
          },
        });
      },
    },
    {
      name: 'a load answered started and refused at its turn (the row holds its room) is exit 2 GPU_BUSY, not a cancel',
      load: () => ({ started: [KEY], refused: [] }),
      status: (call: number) =>
        memory([part('absent', call < 2 ? { state: 'waiting' } : { room: ROOM })]),
      exitCode: 2,
      check: (json: Record<string, unknown>) => {
        expect(json).toMatchObject({
          error: {
            code: 'GPU_BUSY',
            details: { reason: 'no-room', room: { freeMb: 1000 } },
          },
        });
      },
    },
    {
      name: 'an engine that stopped mid-load is exit 2 ENGINE_UNAVAILABLE with its cause, not a cancel',
      load: () => ({ started: [KEY], refused: [] }),
      status: () =>
        memory([
          part('absent', {
            cause: { kind: 'engine-exit', by: 'cuda', at: '2026-10-24T10:00:01.000Z' },
          }),
        ]),
      exitCode: 2,
      check: (json: Record<string, unknown>) => {
        expect(json).toMatchObject({
          error: { code: 'ENGINE_UNAVAILABLE', message: /engine stopped \(cuda\)/ },
        });
      },
    },
    {
      name: 'a part loaded and another refused: exit 0, the refusal stays on the final line',
      load: () => ({
        started: [KEY],
        refused: [{ key: OTHER_KEY, code: 'NO_ROOM', room: ROOM, message: 'VAE needs 300 MB' }],
      }),
      status: () => memory([part('loaded')]),
      exitCode: 0,
      check: (_json: Record<string, unknown>, stderr: string) => {
        expect(stderr).toContain('1 refused: VAE needs 300 MB');
      },
    },
  ])('$name', async ({ load, status, exitCode, check }) => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/memory/load': () => load(),
        '/rpc/memory/status': (_input, call) => status(call),
      }),
    );
    const outcome = await gen(['load', 'qwen-image-2.1', '--wait'], { ONART_URL: url });
    expect(outcome.exitCode).toBe(exitCode);
    check(outcome.json, outcome.stderr);
    expect(inputsOf('/rpc/memory/load')).toEqual([{ targets: [{ model: 'qwen-image-2.1' }] }]);
  });

  it('ends exit 5 `paused` when a pause took the part off before it began: load again after the resume', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/memory/load': () => ({ started: [KEY], refused: [] }),
        '/rpc/memory/status': () =>
          memory([part('absent', { cause: { kind: 'pause', at: '2026-10-24T10:00:01.000Z' } })]),
      }),
    );

    const { exitCode, json } = await gen(['load', 'qwen-image-2.1', '--wait'], { ONART_URL: url });

    expect(exitCode).toBe(5);
    expect(json).toMatchObject({ error: { code: 'CANCELLED', details: { reason: 'paused' } } });
  });
});

/** A studio whose helper loads: `lost(poll)` says whether the status poll (from 1) loses its socket; it reports `loaded` from the sixth answer on. */
async function loadingStudio(lost: (poll: number) => boolean): Promise<string> {
  const normal = studioRoutes({
    '/rpc/memory/load': () => ({ started: ['llm'], refused: [] }),
    '/rpc/memory/status': (_input, answered) =>
      memory([
        part(answered < 6 ? 'loading' : 'loaded', { key: 'llm', role: 'llm', name: 'gemma' }),
      ]),
  });
  let polls = 0;
  return fakeStudio((request, response) => {
    if (request.url !== '/rpc/memory/status') {
      normal(request, response);
      return;
    }
    polls += 1;
    if (lost(polls)) {
      request.socket.destroy();
    } else {
      normal(request, response);
    }
  });
}

describe('onart memory', () => {
  const GPU = {
    totalMb: 24_576,
    freeMb: 4000,
    utilizationPct: 3,
    onartMb: 0,
    othersMb: 20_576,
    foreign: [{ pid: 1, name: 'chrome.exe' }],
    holders: [{ who: 'others', mb: 20_576, names: ['chrome.exe', 'blender.exe'] }],
  };

  it('asks for the parts of every installed model with --installed, and of one with --model', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/memory/status': () => memory([]) }));
    expect((await gen(['memory', '--installed'], { ONART_URL: url })).exitCode).toBe(0);
    expect((await gen(['memory', '--model', 'qwen-image-2.1'], { ONART_URL: url })).exitCode).toBe(
      0,
    );
    expect(inputsOf('/rpc/memory/status')).toEqual([
      { peek: 'installed' },
      { models: ['qwen-image-2.1'] },
    ]);
  });

  it('says on its line who holds the VRAM and why there is no engine to start, and keeps both in the status', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/memory/status': () => ({
          ...memory([]),
          gpu: GPU,
          engine: { state: 'stopped', absent: 'not-installed', alert: null },
        }),
      }),
    );

    const { exitCode, json, stderr } = await gen(['memory'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({
      gpu: { holders: [{ who: 'others', mb: 20_576, names: ['chrome.exe', 'blender.exe'] }] },
      engine: { absent: 'not-installed' },
    });
    expect(stderr).toContain(
      '0 part(s) in memory; 4000 MB VRAM free; VRAM held by others 20576 MB (chrome.exe, blender.exe); no engine to start: not installed',
    );
  });

  it('says on its line what the studio’s own processes hold in RAM, with the models’ share, and the others’ biggest programs', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/memory/status': () => ({
          ...memory([]),
          ram: {
            totalMb: 65_536,
            freeMb: 30_000,
            onartMb: 3100,
            modelsMb: 2400,
            othersMb: 32_436,
            oursFrom: 'processes',
            holders: [
              { who: 'ours', mb: 3100, names: [] },
              { who: 'others', mb: 32_436, names: ['chrome.exe', 'Code.exe'] },
            ],
            processes: [{ pid: 100, name: 'node.exe', mb: 3100 }],
          },
        }),
      }),
    );

    const { json, stderr } = await gen(['memory'], { ONART_URL: url });

    expect(json).toMatchObject({ ram: { onartMb: 3100, modelsMb: 2400, oursFrom: 'processes' } });
    expect(stderr).toContain(
      'RAM held by ours 3100 MB (models 2400 MB), others 32436 MB (chrome.exe, Code.exe)',
    );
  });

  it('adds nothing to the line when nothing holds the VRAM and an engine can start', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/memory/status': () => ({
          ...memory([]),
          gpu: { ...GPU, freeMb: 24_576, othersMb: 0, foreign: [], holders: [] },
          engine: { state: 'stopped', absent: null, alert: null },
        }),
      }),
    );

    const { stderr } = await gen(['memory'], { ONART_URL: url });

    expect(stderr.trim()).toBe('0 part(s) in memory; 24576 MB VRAM free');
  });
});

describe('onart load --llm --wait against a studio busy with the helper', () => {
  it('goes on past a lost poll to the load’s real outcome (a poll answered late is read: studio-call.test.ts)', async () => {
    const url = await loadingStudio((poll) => poll === 3);
    const outcome = await gen(['load', '--llm', '--wait'], { ONART_URL: url });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.json).toMatchObject({
      started: ['llm'],
      parts: [{ key: 'llm', state: 'loaded' }],
    });
  });

  it('still ends STUDIO_UNREACHABLE (exit 4) when the polls never get an answer', async () => {
    const url = await loadingStudio(() => true);
    const outcome = await gen(['load', '--llm', '--wait'], { ONART_URL: url });
    expect(outcome.exitCode).toBe(4);
    expect(outcome.json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE' } });
  });
});

describe('onart unload', () => {
  it('--wait follows the started parts until each has left memory and prints them, exit 0; --to ram follows them to RAM', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/memory/unload': () => ({ started: [KEY], refused: [] }),
        '/rpc/memory/status': (_input, call) => memory([part(call < 2 ? 'unloading' : 'absent')]),
      }),
    );
    const outcome = await gen(['unload', 'qwen-image-2.1', '--wait'], { ONART_URL: url });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.json).toMatchObject({ started: [KEY], parts: [{ state: 'absent' }] });
    expect(inputsOf('/rpc/memory/unload')).toEqual([
      { targets: [{ model: 'qwen-image-2.1' }], to: 'none' },
    ]);

    await stopFakeStudio();
    const ram = await fakeStudio(
      studioRoutes({
        '/rpc/memory/unload': () => ({ started: [KEY], refused: [] }),
        '/rpc/memory/status': (_input, call) =>
          memory([part('loaded', { place: call < 2 ? 'vram' : 'ram' })]),
      }),
    );
    const moved = await gen(['unload', 'qwen-image-2.1', '--to', 'ram', '--wait'], {
      ONART_URL: ram,
    });
    expect(moved.exitCode).toBe(0);
    expect(moved.json).toMatchObject({ parts: [{ state: 'loaded', place: 'ram' }] });

    // the helper is never held in RAM by an unload: its server stops, and that is where the wait ends
    await stopFakeStudio();
    const helper = await fakeStudio(
      studioRoutes({
        '/rpc/memory/unload': () => ({ started: ['llm'], refused: [] }),
        '/rpc/memory/status': (_input, call) =>
          memory([
            part(call < 2 ? 'loaded' : 'absent', { key: 'llm', role: 'llm', name: 'gemma' }),
          ]),
      }),
    );
    const stopped = await gen(['unload', '--llm', '--to', 'ram', '--wait'], { ONART_URL: helper });
    expect(stopped.exitCode).toBe(0);
    expect(stopped.json).toMatchObject({ parts: [{ key: 'llm', state: 'absent' }] });
  });
});
