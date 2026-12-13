import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { guardConnect, guardLookup, MODE_VARIABLE } from './outbound-guard.ts';

const TEST = { file: 'a.test.ts', name: 'a test' };

describe('outbound guard', () => {
  let folder: string;
  let report: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'outbound-guard-'));
    report = join(folder, 'list.jsonl');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });

  /** A socket class whose connect reaches nobody, wrapped by the guard. */
  const fakeSocket = () => {
    const reached: unknown[][] = [];
    const proto = {
      connect(...args: unknown[]) {
        reached.push(args);
        return this;
      },
    };
    guardConnect(proto, { report, test: () => TEST });
    return { proto, reached };
  };

  it('lists a public-address connect with its test and lets it go on (report mode)', () => {
    vi.stubEnv(MODE_VARIABLE, 'report');
    const { proto, reached } = fakeSocket();
    proto.connect({ host: '93.184.216.34', port: 443 });
    expect(reached).toHaveLength(1);
    const [line] = readFileSync(report, 'utf8').trim().split('\n');
    expect(JSON.parse(line ?? '')).toMatchObject({ host: '93.184.216.34', ...TEST });
  });

  it('fails a public-address connect naming the host and the test (fail mode)', () => {
    vi.stubEnv(MODE_VARIABLE, 'fail');
    const { proto, reached } = fakeSocket();
    expect(() => proto.connect(443, 'huggingface.co')).toThrow(
      /huggingface\.co.*a\.test\.ts > a test/,
    );
    expect(() => proto.connect([{ host: 'example.com', port: 80 }, undefined])).toThrow(
      /example\.com/,
    );
    expect(reached).toHaveLength(0);
  });

  it('fails a DNS lookup of a public name and passes an IP literal and loopback', () => {
    vi.stubEnv(MODE_VARIABLE, 'fail');
    const reached: unknown[] = [];
    const owner = { lookup: (host: string) => reached.push(host) };
    guardLookup(owner, { report, test: () => TEST });
    expect(() => owner.lookup('huggingface.co')).toThrow(/huggingface\.co/);
    owner.lookup('localhost');
    owner.lookup('93.184.216.34');
    expect(reached).toEqual(['localhost', '93.184.216.34']);
  });

  it('passes a loopback connect, with the guard failing, on the real socket', async () => {
    vi.stubEnv(MODE_VARIABLE, 'fail');
    const server = net.createServer((socket) => socket.end('ok'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const { port } = server.address() as net.AddressInfo;
      const data = await new Promise<string>((done, fail) => {
        const socket = net.connect(port, 'localhost');
        socket.on('error', fail);
        socket.on('data', (chunk: Buffer) => {
          done(chunk.toString());
        });
      });
      expect(data).toBe('ok');
    } finally {
      server.close();
    }
  });

  it('fails a public-address connect on the real socket, wrapped by the setup', () => {
    vi.stubEnv(MODE_VARIABLE, 'fail');
    expect(() => net.connect(443, 'huggingface.co')).toThrow(
      /huggingface\.co.*outbound-guard\.test\.ts/,
    );
  });
});
