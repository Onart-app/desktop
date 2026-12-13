import { readFileSync } from 'node:fs';

import { GpuStatusSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeNvidiaSmiProbe,
  parseCardsQuery,
  parseComputeApps,
  parseGpuQuery,
  readNvidiaCards,
} from './nvidia-smi.ts';

import type { RunNvidiaSmi } from './nvidia-smi.ts';

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

/** Replays the recorded outputs (nvidia-smi 617.42 on the RTX 3080 Ti, Windows CRLF). */
const replay: RunNvidiaSmi = (args) =>
  Promise.resolve(
    args.some((arg) => arg.startsWith('--query-compute-apps'))
      ? fixture('query-compute-apps.txt')
      : fixture('query-gpu.txt'),
  );

describe('parseGpuQuery', () => {
  it('reads name, total and free MiB from the recorded output', () => {
    expect(parseGpuQuery(fixture('query-gpu.txt'))).toMatchObject({
      name: 'NVIDIA GeForce RTX 3080 Ti',
      totalMb: 12288,
    });
    expect(parseGpuQuery('NVIDIA GeForce RTX 3080 Ti, 12288, 6501, 37\r\n')).toEqual({
      name: 'NVIDIA GeForce RTX 3080 Ti',
      totalMb: 12288,
      freeMb: 6501,
      utilizationPct: 37,
    });
  });

  it.each([
    ['A, 100, 50\n', null],
    ['A, 100, 50, [N/A]\n', null],
    ['A, 100, 50, 140\n', 100],
  ])('reads the load of %j as %j', (text, load) => {
    expect(parseGpuQuery(text)).toMatchObject({ utilizationPct: load });
  });

  it('takes the first GPU and answers null for output it cannot read', () => {
    expect(parseGpuQuery('A, 100, 50\nB, 200, 10\n')).toMatchObject({ name: 'A', freeMb: 50 });
    expect(parseGpuQuery('')).toBeNull();
    expect(parseGpuQuery('No devices were found')).toBeNull();
    expect(parseGpuQuery('name, [N/A], [N/A]')).toBeNull();
  });
});

describe('parseComputeApps', () => {
  it('lists pid and executable name from the recorded output, each pid once', () => {
    const apps = parseComputeApps(fixture('query-compute-apps.txt'));

    expect(apps).toHaveLength(20);
    expect(apps[0]).toEqual({ pid: 21416, name: 'ShellHost.exe' });
    expect(apps.find((app) => app.pid === 11572)?.name).toBe('Photoshop.exe');
    expect(parseComputeApps('7, C:\\a\\x.exe\n7, C:\\a\\x.exe\r\n')).toEqual([
      { pid: 7, name: 'x.exe' },
    ]);
  });

  it('reads each program’s VRAM where the driver prints it (Linux) and none where it prints [N/A] (Windows)', () => {
    expect(parseComputeApps(fixture('query-compute-apps-used-linux.txt'))).toEqual([
      { pid: 2210, name: 'python3', mb: 11_264 },
      { pid: 3377, name: 'train', mb: 1480 },
      { pid: 4410, name: 'Xorg', mb: 24 },
    ]);
    const wddm = parseComputeApps(fixture('query-compute-apps-used-wddm.txt'));
    expect(wddm).toEqual([
      { pid: 13104, name: 'explorer.exe' },
      { pid: 11572, name: 'Photoshop.exe' },
      { pid: 5648, name: 'Figma.exe' },
    ]);
  });

  it('drops lines that are not a pid and a path', () => {
    expect(parseComputeApps('\nNo running processes found\nnot, a pid\n')).toEqual([]);
  });
});

describe('parseCardsQuery', () => {
  it('reads name, memory, driver and compute capability from the recorded output', () => {
    expect(parseCardsQuery(fixture('query-cards.txt'))).toEqual([
      { name: 'NVIDIA GeForce RTX 3090', totalMb: 24_576, driver: '617.42', computeCap: 8.6 },
    ]);
  });

  it('lists every card in order, null for a capability the driver does not print, and drops what it cannot read', () => {
    expect(
      parseCardsQuery('A, 8188, 560.94, 8.9\r\nB, 4096, 552.22, [N/A]\r\nnot a card\r\n'),
    ).toEqual([
      { name: 'A', totalMb: 8188, driver: '560.94', computeCap: 8.9 },
      { name: 'B', totalMb: 4096, driver: '552.22', computeCap: null },
    ]);
    expect(parseCardsQuery('')).toEqual([]);
  });
});

describe('readNvidiaCards', () => {
  it('asks again without the capability when the driver rejects the field', async () => {
    const asked: string[] = [];
    const cards = await readNvidiaCards((args) => {
      asked.push(args.join(' '));
      return asked.length === 1
        ? Promise.reject(new Error('Field "compute_cap" is not a valid field'))
        : Promise.resolve('NVIDIA GeForce GTX 980, 4096, 472.12\r\n');
    });

    expect(cards).toEqual([
      { name: 'NVIDIA GeForce GTX 980', totalMb: 4096, driver: '472.12', computeCap: null },
    ]);
    expect(asked[0]).toContain('compute_cap');
    expect(asked[1]).not.toContain('compute_cap');
  });

  it('answers no cards when nvidia-smi is missing', async () => {
    await expect(
      readNvidiaCards(() => Promise.reject(new Error('spawn nvidia-smi ENOENT'))),
    ).resolves.toEqual([]);
  });
});

describe('makeNvidiaSmiProbe', () => {
  it('answers a GpuStatus the contract accepts, listing foreign processes but not ours', async () => {
    const probe = makeNvidiaSmiProbe({ run: replay, ownPids: () => [11572] });

    const status = await probe.read();

    expect(GpuStatusSchema.parse(status)).toEqual(status);
    expect(status).toMatchObject({ name: 'NVIDIA GeForce RTX 3080 Ti', totalMb: 12288 });
    expect(status?.utilizationPct).toBe(7);
    expect(status?.foreign).toHaveLength(19);
    expect(status?.foreign.some((app) => app.pid === 11572)).toBe(false);
  });

  it('asks for the programs’ memory and carries the figure to the status; a driver that rejects the column is asked without it', async () => {
    const asked: string[] = [];
    const probe = makeNvidiaSmiProbe({
      run: (args) => {
        const query = args.join(' ');
        asked.push(query);
        if (query.includes('used_memory')) return Promise.reject(new Error('not a valid field'));
        return replay(args);
      },
    });
    expect((await probe.read())?.foreign).toHaveLength(20);
    expect(asked.filter((query) => query.includes('compute-apps'))).toHaveLength(2);

    const linux = makeNvidiaSmiProbe({
      run: (args) =>
        args.some((arg) => arg.startsWith('--query-compute-apps'))
          ? Promise.resolve(fixture('query-compute-apps-used-linux.txt'))
          : replay(args),
    });
    const status = await linux.read();
    expect(GpuStatusSchema.parse(status)).toEqual(status);
    expect(status?.foreign[0]).toEqual({ pid: 2210, name: 'python3', mb: 11_264 });
  });

  it('lists every card with its index and uuid when nvidia-smi prints two, the first being the reading’s own card', async () => {
    const probe = makeNvidiaSmiProbe({
      run: (args) => {
        const query = args.join(' ');
        if (query.includes('index,uuid')) {
          return Promise.resolve(
            '0, GPU-aaaa, NVIDIA GeForce RTX 3090, 24576, 20000\r\n1, GPU-bbbb, NVIDIA GeForce RTX 3080 Ti, 12288, 11000\r\n',
          );
        }
        return Promise.resolve(
          query.includes('compute-apps')
            ? ''
            : 'NVIDIA GeForce RTX 3090, 24576, 20000, 5\r\nNVIDIA GeForce RTX 3080 Ti, 12288, 11000, 0\r\n',
        );
      },
    });

    const status = await probe.read();

    expect(GpuStatusSchema.parse(status)).toEqual(status);
    expect(status).toMatchObject({ name: 'NVIDIA GeForce RTX 3090', totalMb: 24_576 });
    expect(status?.cards).toEqual([
      {
        index: 0,
        uuid: 'GPU-aaaa',
        name: 'NVIDIA GeForce RTX 3090',
        totalMb: 24_576,
        freeMb: 20_000,
      },
      {
        index: 1,
        uuid: 'GPU-bbbb',
        name: 'NVIDIA GeForce RTX 3080 Ti',
        totalMb: 12_288,
        freeMb: 11_000,
      },
    ]);
  });

  it('still answers when only the process list fails, with no foreign processes', async () => {
    const probe = makeNvidiaSmiProbe({
      run: (args) =>
        args.some((arg) => arg.startsWith('--query-compute-apps'))
          ? Promise.reject(new Error('apps failed'))
          : replay(args),
    });

    expect((await probe.read())?.foreign).toEqual([]);
  });

  it('answers null and tells onError when nvidia-smi is missing or prints nonsense', async () => {
    const errors: unknown[] = [];
    const missing = makeNvidiaSmiProbe({
      run: () => Promise.reject(new Error('spawn nvidia-smi ENOENT')),
      onError: (error) => errors.push(error),
    });
    const garbage = makeNvidiaSmiProbe({ run: () => Promise.resolve('Failed to initialize NVML') });

    expect(await missing.read()).toBeNull();
    expect(errors).toHaveLength(1);
    expect(await garbage.read()).toBeNull();
  });
});
