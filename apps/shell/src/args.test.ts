import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkDataDir, parseShellArgs } from './args.ts';

const DIR = join('E:\\', 'scratch', 'data');
const REPO = join('E:\\', 'Onart');

describe('parseShellArgs', () => {
  it('reads the data dir and leaves the port to the studio’s config', () => {
    expect(parseShellArgs(['--data-dir', DIR])).toEqual({ dataDir: DIR, port: undefined });
  });

  it('reads an explicit port and ignores Electron switches and the script path', () => {
    expect(
      parseShellArgs(['E:\\app\\main.mjs', '--no-sandbox', '--port=9301', '--data-dir', DIR]),
    ).toEqual({ dataDir: DIR, port: 9301 });
  });

  it('leaves the data dir open when the flag is absent (an installed app reads its pointer), but not when it is empty', () => {
    expect(parseShellArgs([])).toEqual({ dataDir: undefined, port: undefined });
    expect(parseShellArgs(['--data-dir'])).toEqual({ error: '--data-dir <dir> is required' });
    expect(parseShellArgs(['--data-dir='])).toEqual({ error: '--data-dir <dir> is required' });
  });

  it('refuses a relative data dir and one on C:', () => {
    expect(parseShellArgs(['--data-dir', 'data'])).toHaveProperty('error');
    const onC = parseShellArgs(['--data-dir', 'C:\\Users\\x\\data']);
    expect(onC).toHaveProperty('error');
    expect(JSON.stringify(onC)).toContain('C:');
  });

  it('takes a data dir on C: in an installed app, which keeps no guard on the system drive, and still no network form', () => {
    const packaged = { packaged: true };
    expect(parseShellArgs(['--data-dir', 'C:\\Users\\x\\data'], undefined, packaged)).toEqual({
      dataDir: 'C:\\Users\\x\\data',
      port: undefined,
    });
    expect(checkDataDir('C:\\data', 'onart-data.json', packaged)).toBe('C:\\data');
    expect(checkDataDir('\\\\host\\share\\x', 'onart-data.json', packaged)).toHaveProperty('error');
  });

  it.each(['\\\\?\\C:\\data', '\\\\localhost\\C$\\data', '\\\\?\\UNC\\host\\share'])(
    'refuses the long and network form %j',
    (dir) => {
      expect(parseShellArgs(['--data-dir', dir])).toHaveProperty('error');
    },
  );

  it('checks the resolved path of a drive-relative form', () => {
    // On Windows a rooted path resolves against the current drive: refused when that is C:.
    const result = parseShellArgs(['--data-dir', '\\data']);
    expect(JSON.stringify(result).includes('"error"')).toBe(
      process.cwd().toLowerCase().startsWith('c:'),
    );
  });

  it('allows a data dir inside the install folder (the default)', () => {
    const dir = join('E:\\', 'Onart', 'data');
    expect(parseShellArgs(['--data-dir', dir])).toHaveProperty('dataDir');
  });

  it('refuses a port flag without a value', () => {
    expect(parseShellArgs(['--data-dir', DIR, '--port'])).toHaveProperty('error');
  });
});

describe('parseShellArgs: the agent flags', () => {
  const INSTANCE = [
    '--data-dir',
    DIR,
    '--port',
    '9271',
    '--agent-port',
    '9261',
    '--instance',
    'try-1',
  ];

  it('reads the user’s window: --agent-port 9260 and nothing else', () => {
    expect(parseShellArgs(['--data-dir', DIR, '--agent-port', '9260'])).toEqual({
      dataDir: DIR,
      port: undefined,
      agentPort: 9260,
      instance: undefined,
    });
    expect(parseShellArgs(['--data-dir', DIR])).toMatchObject({
      agentPort: undefined,
      instance: undefined,
    });
  });

  it('reads --hmr as a bare flag of the user’s window, absent otherwise', () => {
    expect(parseShellArgs(['--data-dir', DIR, '--hmr'])).toMatchObject({ hmr: true });
    expect(parseShellArgs(['--data-dir', DIR, '--agent-port', '9260', '--hmr'])).toMatchObject({
      hmr: true,
      agentPort: 9260,
    });
    expect(parseShellArgs(['--data-dir', DIR])).toMatchObject({ hmr: undefined });
  });

  it('reads an instance with its defaults', () => {
    expect(parseShellArgs(INSTANCE)).toEqual({
      dataDir: DIR,
      port: 9271,
      agentPort: 9261,
      instance: { name: 'try-1', scale: 1, width: 1440, height: 900, browser: false, idleMin: 30 },
    });
  });

  it('reads --scale, --size, --browser and --idle-min', () => {
    const result = parseShellArgs([
      ...INSTANCE,
      '--scale=2',
      '--size',
      '390x844',
      '--browser',
      '--idle-min=5',
    ]);
    expect(result).toMatchObject({
      instance: { scale: 2, width: 390, height: 844, browser: true, idleMin: 5 },
    });
  });

  it('refuses --instance without --agent-port, --port or --data-dir (amendment 14)', () => {
    expect(parseShellArgs(['--data-dir', DIR, '--port', '9271', '--instance', 'a'])).toEqual({
      error: '--instance needs --agent-port',
    });
    expect(parseShellArgs(['--data-dir', DIR, '--agent-port', '9261', '--instance', 'a'])).toEqual({
      error: '--instance needs --port (the studio it attaches to)',
    });
    expect(parseShellArgs(['--port', '9271', '--agent-port', '9261', '--instance', 'a'])).toEqual({
      error: '--instance needs --data-dir (its own folder)',
    });
  });

  it.each(['9240', '9241', '9245', '9227'])(
    'refuses the user’s studio, engine, LLM or reserved port %s for an instance',
    (port) => {
      const args = INSTANCE.map((arg) => (arg === '9271' ? port : arg));
      expect(parseShellArgs(args, REPO)).toMatchObject({
        error: expect.stringContaining(`--port ${port}`) as string,
      });
    },
  );

  it.each([join(REPO, 'data'), join(REPO, 'data', 'x'), join(REPO, 'DATA', 'Sub')])(
    'refuses the user’s data folder %s for an instance',
    (dir) => {
      const args = INSTANCE.map((arg) => (arg === DIR ? dir : arg));
      expect(parseShellArgs(args, REPO)).toMatchObject({
        error: expect.stringContaining("user's data folder") as string,
      });
    },
  );

  it('accepts an instance’s own folder beside the repo’s data and a folder named like it', () => {
    for (const dir of [join(REPO, '.cache', 'agent', 'a1', 'data'), join(REPO, 'database')]) {
      const args = INSTANCE.map((arg) => (arg === DIR ? dir : arg));
      expect(parseShellArgs(args, REPO)).toMatchObject({ instance: { name: 'try-1' } });
    }
  });

  it('lets the user’s own window use its data and its port', () => {
    expect(
      parseShellArgs(
        ['--data-dir', join(REPO, 'data'), '--port', '9240', '--agent-port', '9260'],
        REPO,
      ),
    ).toMatchObject({ agentPort: 9260, instance: undefined });
  });

  it('refuses --browser (and the other instance flags) beside the agent flag but without --instance (amendment 14)', () => {
    for (const flag of [
      ['--browser'],
      ['--scale', '2'],
      ['--size', '800x600'],
      ['--idle-min', '9'],
    ]) {
      const result = parseShellArgs(['--data-dir', DIR, '--agent-port', '9260', ...flag]);
      expect(result).toEqual({ error: `${String(flag[0])} needs --instance` });
    }
  });

  it.each(['9259', '9270', '0', 'abc', '92611'])(
    'refuses the instance agent port %j (only 9261-9269 are slots 1-9)',
    (port) => {
      const args = INSTANCE.map((arg) => (arg === '9261' ? port : arg));
      expect(parseShellArgs(args)).toHaveProperty('error');
    },
  );

  it.each(['9261', '9259'])('refuses the user’s agent port %j (slot 0 is 9260 only)', (port) => {
    expect(parseShellArgs(['--data-dir', DIR, '--agent-port', port])).toHaveProperty('error');
  });

  it('accepts the edges of the instance ports', () => {
    for (const port of ['9261', '9269']) {
      const args = INSTANCE.map((arg) => (arg === '9261' ? port : arg));
      expect(parseShellArgs(args)).toMatchObject({ agentPort: Number(port) });
    }
  });

  it.each([
    ['--instance', 'Upper'],
    ['--instance', 'a'.repeat(33)],
    ['--scale', '0.4'],
    ['--scale', 'two'],
    ['--size', '1440'],
    ['--size', '8000x900'],
    ['--idle-min', '0'],
    ['--idle-min', '1.5'],
  ])('refuses %s %s', (flag, value) => {
    const base = ['--data-dir', DIR, '--port', '9271', '--agent-port', '9261'];
    const named = flag === '--instance' ? [] : ['--instance', 'ok'];
    expect(parseShellArgs([...base, ...named, flag, value])).toHaveProperty('error');
  });

  it('refuses a flag without a value', () => {
    expect(parseShellArgs([...INSTANCE, '--size'])).toHaveProperty('error');
    expect(parseShellArgs([...INSTANCE, '--scale'])).toHaveProperty('error');
  });
});

describe('checkDataDir', () => {
  it('judges a pointer by the same rules and names it in the refusal', () => {
    expect(checkDataDir(DIR, 'onart-data.json')).toBe(DIR);
    expect(checkDataDir('data', 'onart-data.json')).toEqual({
      error: 'onart-data.json must be an absolute path, got data',
    });
    expect(JSON.stringify(checkDataDir('C:\\data', 'onart-data.json'))).toContain(
      'onart-data.json',
    );
    expect(checkDataDir('\\\\host\\share\\x', 'onart-data.json')).toHaveProperty('error');
    expect(checkDataDir(42, 'onart-data.json')).toEqual({
      error: 'onart-data.json <dir> is required',
    });
  });
});
