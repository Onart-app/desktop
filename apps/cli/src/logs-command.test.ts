import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gen, genShort } from './testing/fake-studio.ts';

let dataDir: string;
const ESC = String.fromCharCode(27);
/** An instant `minutes` ago, so `--since` has a fixed answer on any day. */
const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
const pino = (time: string, level: string, msg: string, extra: object = {}): string =>
  JSON.stringify({ level, time, pid: 1, hostname: 'h', module: 'queue', msg, ...extra });

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'cli-logs-'));
  mkdirSync(join(dataDir, 'logs'));
  writeFileSync(
    join(dataDir, 'logs', 'studio.log'),
    [
      pino(ago(30), 'info', 'job started'),
      pino(ago(20), 'error', 'job failed', {
        err: { type: 'Error', message: 'CUDA out of memory', stack: 'x'.repeat(5000) },
      }),
      pino(ago(10), 'info', 'z'.repeat(1000)),
    ].join('\n'),
  );
  writeFileSync(
    join(dataDir, 'logs', 'engine.log'),
    `${ESC}[32m[INFO]${ESC}[0m model loaded\n${ESC}[31m[ERROR]${ESC}[0m Traceback in sampler\n`,
  );
  writeFileSync(
    join(dataDir, 'logs', 'llm.log'),
    [
      '0.01.1 I slot print_timing: id 0 | task 1 | prompt eval time = 12 ms',
      '0.02.1 W srv operator(): got exception: {"error":{"message":"a secret prompt text"}}',
    ].join('\n'),
  );
});
afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const logs = (...argv: string[]) =>
  genShort(['logs', ...argv, '--data-dir', dataDir], { ONART_URL: 'http://127.0.0.1:9' });

describe('onart logs', () => {
  it('reads a log with no studio running: studio lines compact, colour gone, long lines cut, errors only on ask', async () => {
    const all = await logs('back');
    expect(all).toMatchObject({ exitCode: 0, json: { source: 'back' } });
    const lines = all.json.lines as string[];
    expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:]+Z info queue job started$/);
    expect(lines[1]).toMatch(/Z error queue job failed \| Error: CUDA out of memory$/);
    expect(lines[2]?.length).toBeLessThan(400);
    expect(all.json).not.toHaveProperty('file');
    expect((await logs('back', '--full')).json.file).toEqual(expect.stringContaining('studio.log'));
    const errors = await logs('back', '--errors');
    expect(errors.json.lines).toHaveLength(1);
    const engine = await logs('engine', '--errors');
    expect(engine.json.lines).toEqual(['[ERROR] Traceback in sampler']);
    const recent = await logs('back', '--since', '25m', '--grep', 'FAILED');
    expect(recent.json.lines).toHaveLength(1);
    expect((await logs('back', '--since', '15m')).json.lines).toHaveLength(1);
  });

  it('refuses to guess the folder under ONART_URL, says a missing file, and withholds the helper lines that echo a request', async () => {
    const unknown = await genShort(['logs', 'back'], { ONART_URL: 'http://127.0.0.1:9' });
    expect(unknown).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
    expect(JSON.stringify(unknown.json)).toContain('--data-dir');
    const none = await logs('front');
    expect(none.json.lines).toEqual([]);
    expect(none.json.note).toMatch(/no file/);
    const helper = await logs('llm');
    expect(helper.json.withheld).toBe(1);
    expect(JSON.stringify(helper.json)).not.toContain('secret');
  });

  it('keeps an error banner whole under --errors, and leaves the frontend-version banner out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cli-logs-banner-'));
    try {
      mkdirSync(join(dir, 'logs'));
      const banner = '********** ERROR ***********';
      writeFileSync(
        join(dir, 'logs', 'engine.log'),
        [
          `${ESC}[31m[ERROR]${ESC}[0m ${banner}`,
          'The ComfyUI frontend is shipped in a pip package so it needs to be updated separately.',
          banner,
          `${ESC}[31m[ERROR]${ESC}[0m ${banner}`,
          'Cannot load the custom node: missing foo.py',
          banner,
          `${ESC}[32m[INFO]${ESC}[0m Starting server`,
        ].join('\n'),
      );
      const errors = await genShort(['logs', 'engine', '--errors', '--data-dir', dir], {
        ONART_URL: 'http://127.0.0.1:9',
      });
      expect(errors.json.lines).toEqual([
        `[ERROR] ${banner}`,
        'Cannot load the custom node: missing foo.py',
        banner,
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('lists the sources with their size, and names the sources for a wrong one', async () => {
    const list = await gen(['logs', '--data-dir', dataDir]);
    const sources = list.json.sources as { name: string; bytes: number; lastAt?: string }[];
    expect(sources.find((one) => one.name === 'back')?.bytes).toBeGreaterThan(0);
    expect(sources.find((one) => one.name === 'front')).toEqual({ name: 'front', bytes: 0 });
    const wrong = await logs('nope');
    expect(wrong).toMatchObject({ exitCode: 1, json: { error: { code: 'INVALID_INPUT' } } });
    expect(JSON.stringify(wrong.json)).toContain('engine');
  });
});
