import { describe, expect, it } from 'vitest';

import { PassThrough } from 'node:stream';

import { parseMcpArgs, serveMcp } from './serve.ts';

describe('parseMcpArgs', () => {
  it('defaults to a 3 s bound and no author', () => {
    expect(parseMcpArgs([])).toEqual({ timeoutMs: 3000 });
  });

  it('reads --author and --timeout in any order', () => {
    expect(parseMcpArgs(['--timeout', '5000', '--author', 'agent:fern'])).toEqual({
      author: 'agent:fern',
      timeoutMs: 5000,
    });
  });

  it('reads --http with the default port, or with --port', () => {
    expect(parseMcpArgs(['--http'])).toEqual({ timeoutMs: 3000, http: true, port: 9243 });
    expect(parseMcpArgs(['--http', '--port', '9300'])).toEqual({
      timeoutMs: 3000,
      http: true,
      port: 9300,
    });
    expect(parseMcpArgs(['--port', '0', '--http']).port).toBe(0);
  });

  it('refuses every argument list that is not a timeout, a port, an author or the http switch', () => {
    for (const args of [
      ['--timeout', 'soon'],
      ['--http', '--port', 'x'],
      ['--http', '--port', '70000'],
      ['--http', '--port', '1.5'],
      ['--http', '--port'],
      ['--timeout', '0'],
      ['--port', '1'],
      ['--author'],
      ['--author', '--timeout', '5'],
      ['stray'],
    ]) {
      expect(() => parseMcpArgs(args), args.join(' ')).toThrow(RangeError);
    }
  });
});

describe('serveMcp --http', () => {
  it('ends the process itself once the server is closed after stdin ended', async () => {
    const stdin = new PassThrough();
    const ended: number[] = [];
    const io = { env: {}, cwd: '.', stdout: () => undefined, stderr: () => undefined };
    const serving = serveMcp(['--http', '--port', '0'], io, {
      stdin,
      endProcess: (code) => ended.push(code),
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(ended).toEqual([]);
    stdin.end();
    expect(await serving).toBe(0);
    expect(ended).toEqual([0]);
  });
});
