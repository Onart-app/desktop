import { afterEach, describe, expect, it } from 'vitest';

import {
  closeListener,
  fakeStudio,
  gen,
  inputsOf,
  REFUSING_URL,
  rpc,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

import type { LauncherRun, RunLauncher } from './launcher-process.ts';
import type { HardwareReport, SystemStatus } from '@onart/contracts';

const STATUS: SystemStatus = {
  version: '0.0.0',
  startedAt: '2026-10-16T10:00:00.000Z',
  engine: { kind: 'comfy', state: 'stopped', model: null },
  queue: {
    paused: false,
    running: null,
    queued: 0,
    waitingGpu: 0,
    llm: [],
    loaded: [],
    warming: null,
    waitingModel: 0,
    spell: null,
    turns: [],
  },
  gpu: null,
  memory: { totalMb: 65_536, freeMb: 24_000 },
  disks: [],
};

afterEach(stopFakeStudio);

describe('onart status', () => {
  it('prints system.status and sends the client header', async () => {
    const url = await fakeStudio(rpc(200, STATUS));
    const { exitCode, json, stderr } = await gen(['status'], { ONART_URL: `${url}/` });
    expect(exitCode).toBe(0);
    expect(json).toEqual(STATUS);
    // the PC's RAM and the models in VRAM ride the same JSON as the GPU, with no extra code
    expect(json).toMatchObject({
      memory: { totalMb: 65_536 },
      queue: { loaded: [], warming: null },
    });
    expect(stderr).toMatch(/engine stopped/);
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.url).toBe('/rpc/system/status');
    expect(seen[0]?.headers['x-onart-client']).toBe('cli');
  });

  it('says on the human line that the studio is on maintenance, with the message', async () => {
    const url = await fakeStudio(
      rpc(200, { ...STATUS, maintenance: { message: 'Back at 18:00' } }),
    );
    const { exitCode, stderr } = await gen(['status'], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(stderr).toMatch(/on maintenance: Back at 18:00/);
  });

  it('keeps an AppError code and maps it to an exit code', async () => {
    const url = await fakeStudio(
      rpc(400, { defined: true, code: 'INVALID_INPUT', status: 400, message: 'bad', data: {} }),
    );
    const { exitCode, json } = await gen(['status'], { ONART_URL: url });
    expect(exitCode).toBe(1);
    expect(json).toEqual({
      error: {
        code: 'INVALID_INPUT',
        message: 'bad',
        details: {},
        usage: 'onart status [options]',
      },
    });
  });

  it('reports an engine error as exit 2', async () => {
    const url = await fakeStudio(
      rpc(503, { defined: true, code: 'ENGINE_UNAVAILABLE', status: 503, message: 'down' }),
    );
    const { exitCode, json } = await gen(['status'], { ONART_URL: url });
    expect(exitCode).toBe(2);
    expect(json).toEqual({
      error: { code: 'ENGINE_UNAVAILABLE', message: 'down', next: 'onart logs engine --errors' },
    });
  });

  it('reports an answer outside the contract as INTERNAL', async () => {
    const url = await fakeStudio(
      rpc(500, { defined: false, code: 'INTERNAL_SERVER_ERROR', status: 500, message: 'x' }),
    );
    const { exitCode, json } = await gen(['status'], { ONART_URL: url });
    expect(exitCode).toBe(2);
    expect(json).toMatchObject({ error: { code: 'INTERNAL' } });
  });

  it('rejects a status of the wrong shape', async () => {
    const url = await fakeStudio(rpc(200, { version: '0.0.0' }));
    const { exitCode, json } = await gen(['status'], { ONART_URL: url });
    expect(exitCode).toBe(2);
    expect(json).toMatchObject({ error: { code: 'INTERNAL' } });
  });

  it('reports a foreign HTTP answer as INTERNAL, not as a down studio', async () => {
    for (const status of [200, 404]) {
      const url = await fakeStudio((_request, response) => {
        response.writeHead(status, { 'content-type': 'text/html' });
        response.end('<html>not a studio</html>');
      });
      const { exitCode, json } = await gen(['status'], { ONART_URL: url });
      expect(exitCode).toBe(2);
      expect(json).toMatchObject({ error: { code: 'INTERNAL' } });
      await closeListener();
    }
  });

  it('prints the hardware summary the studio reports as it is', async () => {
    const hardware = {
      build: 'cu130',
      tier: 'good',
      budgetMb: 24_576,
      device: { vendor: 'nvidia', name: 'NVIDIA GeForce RTX 3090' },
      warnings: [],
    };
    const url = await fakeStudio(rpc(200, { ...STATUS, hardware }));
    const { json } = await gen(['status'], { ONART_URL: url });
    expect(json).toMatchObject({ hardware });
  });

  it('exits 4 when nothing listens', async () => {
    const url = REFUSING_URL;
    const { exitCode, json, stderr } = await gen(['status'], { ONART_URL: url });
    expect(exitCode).toBe(4);
    expect(json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE', details: { url } } });
    expect(stderr).toMatch(/ECONNREFUSED/);
  });

  it('exits 4 within the timeout when the studio hangs', async () => {
    const url = await fakeStudio(() => undefined);
    const started = performance.now();
    const { exitCode, json } = await gen(['--timeout', '200', 'status'], { ONART_URL: url });
    expect(exitCode).toBe(4);
    expect(json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE' } });
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('refuses a ONART_URL that is not http(s)', async () => {
    const { exitCode, json } = await gen(['status'], { ONART_URL: 'ftp://x' });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
});

describe('onart hardware', () => {
  const REPORT: HardwareReport = {
    build: 'rocm',
    tier: 'small',
    budgetMb: 8192,
    device: { vendor: 'amd', name: 'AMD Radeon RX 6600' },
    warnings: ['unverified'],
    facts: {
      gpus: [
        {
          vendor: 'amd',
          name: 'AMD Radeon RX 6600',
          vramMb: 8192,
          integrated: false,
          driver: '32.0.21025.1004',
          computeCap: null,
        },
      ],
      ramMb: 32_768,
      os: { platform: 'win32', release: '10.0.26300', build: 26_300 },
      engineDisk: { drive: 'E:', freeMb: 400_000 },
    },
    models: [{ model: 'qwen-image-2.1', variant: 'q4', fit: 'full' }],
  };

  it('prints system.hardware as it is, with a line a person reads, and asks for the last read', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/system/hardware': () => REPORT }));

    const { exitCode, json, stderr } = await gen(['hardware'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toEqual(REPORT);
    expect(stderr).toContain(
      'AMD Radeon RX 6600: torch build rocm, local models small (unverified)',
    );
    expect(inputsOf('/rpc/system/hardware')).toEqual([undefined]);
  });

  it('reads the PC again with --refresh', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/system/hardware': () => REPORT }));

    await gen(['hardware', '--refresh'], { ONART_URL: url });

    expect(inputsOf('/rpc/system/hardware')).toEqual([{ refresh: true }]);
  });

  it('names a PC with no card, and passes a studio that cannot be reached on as exit 4', async () => {
    const none = { ...REPORT, build: 'cpu', tier: 'none', device: null, warnings: [], facts: null };
    const url = await fakeStudio(studioRoutes({ '/rpc/system/hardware': () => none }));
    expect((await gen(['hardware'], { ONART_URL: url })).stderr).toContain('no graphics card');

    await closeListener();
    expect((await gen(['hardware'], { ONART_URL: url })).exitCode).toBe(4);
  });
});

describe('onart environment', () => {
  const FAILED = {
    state: 'failed',
    reason: 'No space left on device',
    step: 'packages',
    retry: 'install',
    failure: { kind: 'disk-full', way: 'free-space' },
  };

  it('prints environment.status as it is, with the typed reason and its way out on the line', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/environment/status': () => FAILED }));

    const { exitCode, json, stderr } = await gen(['environment'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toEqual(FAILED);
    expect(stderr).toContain(
      'engine environment failed: disk-full, way out free-space (retry: install)',
    );
  });
});

describe('onart where', () => {
  it('prints the pair of a relative path', async () => {
    const { exitCode, json } = await gen(['where', 'out/x.png']);
    expect(exitCode).toBe(0);
    expect(json).toEqual({ win: 'E:\\MyStudio\\out\\x.png', wsl: '/mnt/e/MyStudio/out/x.png' });
  });

  it('exits 1 for a path with no WSL form', async () => {
    const { exitCode, json } = await gen(['where', '\\\\server\\share\\x']);
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({
      error: { code: 'INVALID_INPUT', details: { path: '\\\\server\\share\\x' } },
    });
  });
});

describe('onart up / onart down', () => {
  const fakeLauncher = (run: LauncherRun) => {
    const calls: (readonly string[])[] = [];
    const launcher: RunLauncher = (args) => {
      calls.push(args);
      return Promise.resolve(run);
    };
    return { calls, launcher };
  };

  it('runs the launcher with up --open and passes its result on', async () => {
    const result = { state: 'running', pid: 42, action: 'started', opened: true };
    const { calls, launcher } = fakeLauncher({
      exitCode: 0,
      stdout: `${JSON.stringify(result)}\n`,
      stderr: 'Onart started\n',
    });
    const { exitCode, json, stderr } = await gen(['up', '--open'], {}, launcher);
    expect(calls).toEqual([['up', '--open']]);
    expect(exitCode).toBe(0);
    expect(json).toEqual(result);
    expect(stderr).toMatch(/Onart started/);
  });

  it('keeps the launcher error and its exit code', async () => {
    const error = { code: 'CONFLICT', message: 'Port 9240 is held by x.exe (PID 7)' };
    const { calls, launcher } = fakeLauncher({
      exitCode: 1,
      stdout: `${JSON.stringify({ error })}\n`,
      stderr: 'Onart: Port 9240 is held\n',
    });
    const { exitCode, json } = await gen(['down'], {}, launcher);
    expect(calls).toEqual([['down']]);
    expect(exitCode).toBe(1);
    expect(json).toEqual({ error });
  });

  it('never forces a stop over the user’s open work, and words that refusal without naming it', async () => {
    const forced = fakeLauncher({ exitCode: 0, stdout: '{}\n', stderr: '' });
    const refused = await gen(['down', '--force'], {}, forced.launcher);
    expect(forced.calls).toEqual([]);
    expect(refused).toMatchObject({ exitCode: 1, json: { error: { code: 'FORBIDDEN' } } });
    const error = {
      code: 'CONFLICT',
      message: 'An anonymous session is open: stopping the studio would delete its frames.',
      details: { reason: 'anonymous' },
    };
    const open = fakeLauncher({
      exitCode: 1,
      stdout: `${JSON.stringify({ error })}\n`,
      stderr: '',
    });
    const { json } = await gen(['down'], {}, open.launcher);
    expect(JSON.stringify(json)).not.toMatch(/anonymous/i);
    expect(json).toMatchObject({ error: { code: 'CONFLICT', details: { reason: 'unsaved' } } });
  });

  it('reports INTERNAL when the launcher prints no JSON', async () => {
    const { launcher } = fakeLauncher({ exitCode: 10, stdout: '', stderr: 'needs Node 26' });
    const { exitCode, json } = await gen(['up'], {}, launcher);
    expect(exitCode).toBe(10);
    expect(json).toMatchObject({
      error: { code: 'INTERNAL', message: /needs Node 26/, next: 'onart logs console' },
    });
  });
});

describe('onart usage', () => {
  it('exits 1 for an unknown command or a bad option', async () => {
    for (const argv of [['bogus'], ['--timeout', '-5', 'status'], ['where']]) {
      const { exitCode, json } = await gen(argv);
      expect(exitCode).toBe(1);
      expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
  });
});

describe('onart pp', () => {
  const FRAME = 'frm_0123456789';
  const SUBMITTED = {
    turnId: 'trn_0123456789',
    jobIds: ['job_0123456789'],
    cached: [],
    warnings: [],
  };

  it('posts the procedure and frame to postprocess.run and prints the submit result', async () => {
    let body = '';
    const url = await fakeStudio((request, response) => {
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        rpc(200, SUBMITTED)(request, response);
      });
    });
    const { exitCode, json, stderr } = await gen(['pp', '2048', FRAME, '--author', 'agent:x'], {
      ONART_URL: url,
    });
    expect(exitCode).toBe(0);
    expect(json).toEqual(SUBMITTED);
    expect(stderr).toMatch(/queued job_0123456789/);
    expect(seen[0]?.url).toBe('/rpc/postprocess/run');
    expect(JSON.parse(body)).toEqual({
      json: { frameId: FRAME, kind: 'upscale-2048', author: 'agent:x' },
    });
  });

  it('says so when the child already exists (cached) and passes --force', async () => {
    let body = '';
    const cached = {
      ...SUBMITTED,
      cached: [{ jobId: 'job_0123456789', frameId: 'frm_aaaaaaaaaa' }],
    };
    const url = await fakeStudio((request, response) => {
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        rpc(200, cached)(request, response);
      });
    });
    const { json, stderr } = await gen(['pp', '2048', FRAME, '--force'], { ONART_URL: url });
    expect(json).toEqual(cached);
    expect(stderr).toMatch(/already done: frm_aaaaaaaaaa/);
    expect(JSON.parse(body)).toEqual({
      json: { frameId: FRAME, kind: 'upscale-2048', author: 'agent:cli', force: true },
    });
  });

  it('sends `onart pp cutout` as the cutout procedure', async () => {
    let body = '';
    const url = await fakeStudio((request, response) => {
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        rpc(200, SUBMITTED)(request, response);
      });
    });
    const { exitCode } = await gen(['pp', 'cutout', FRAME], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(JSON.parse(body)).toEqual({
      json: { frameId: FRAME, kind: 'cutout', author: 'agent:cli' },
    });
  });

  it('sends `onart pp whiten` as the whiten procedure', async () => {
    let body = '';
    const url = await fakeStudio((request, response) => {
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      request.on('end', () => {
        rpc(200, SUBMITTED)(request, response);
      });
    });
    const { exitCode } = await gen(['pp', 'whiten', FRAME], { ONART_URL: url });
    expect(exitCode).toBe(0);
    expect(JSON.parse(body)).toEqual({
      json: { frameId: FRAME, kind: 'whiten', author: 'agent:cli' },
    });
  });

  it('keeps the studio error and exit code (a missing frame is exit 1)', async () => {
    const url = await fakeStudio(
      rpc(404, { defined: true, code: 'NOT_FOUND', status: 404, message: `No frame ${FRAME}` }),
    );
    const { exitCode, json } = await gen(['pp', '2048', FRAME], { ONART_URL: url });
    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('refuses a bad procedure, frame id or author before calling the studio', async () => {
    const url = await fakeStudio(rpc(200, SUBMITTED));
    for (const argv of [
      ['pp', '4096', FRAME],
      ['pp', '2048', 'not-a-frame'],
      ['pp', '2048', FRAME, '--author', 'nobody'],
    ]) {
      const { exitCode, json } = await gen(argv, { ONART_URL: url });
      expect(exitCode).toBe(1);
      expect(json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(seen).toHaveLength(0);
  });

  it('exits 4 when the studio is down', async () => {
    const { exitCode } = await gen(['pp', '2048', FRAME], { ONART_URL: REFUSING_URL });
    expect(exitCode).toBe(4);
  });
});
