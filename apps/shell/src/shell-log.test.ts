import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createShellLog, errorText, logLine, shellLogFile } from './shell-log.ts';

const NOW = Date.UTC(2026, 9, 19, 12, 30, 5, 123);

describe('shellLogFile', () => {
  it('is main.log in the folder Electron’s logs path points at, which `logs --source shell` reads', () => {
    const dataDir = join('E:\\', 'data');
    expect(shellLogFile(dataDir)).toBe(join(dataDir, 'shell', 'logs', 'main.log'));
  });
});

describe('logLine', () => {
  it('is one JSON line with the ISO time, the level, the message and the fields', () => {
    const line = logLine('warn', 'agent-api-refused', { status: 403, path: '/eval' }, NOW);
    expect(line.endsWith('\n')).toBe(true);
    expect(JSON.parse(line)).toEqual({
      time: '2026-10-19T12:30:05.123Z',
      level: 'warn',
      msg: 'agent-api-refused',
      status: 403,
      path: '/eval',
    });
    expect(line.slice(0, -1)).not.toContain('\n');
  });

  it('keeps a field from overwriting the time, the level or the message', () => {
    const parsed: unknown = JSON.parse(
      logLine('info', 'start', { time: 'x', level: 'y', msg: 'z' }, NOW),
    );
    expect(parsed).toMatchObject({ time: '2026-10-19T12:30:05.123Z', level: 'info', msg: 'start' });
  });

  it('cuts a long text field, so a stack cannot fill the file', () => {
    const parsed = JSON.parse(logLine('error', 'x', { reason: 'a'.repeat(5000) }, NOW)) as {
      reason: string;
    };
    expect(parsed.reason.length).toBe(501);
    expect(parsed.reason.endsWith('…')).toBe(true);
  });

  it('puts a newline inside a field on one line', () => {
    const line = logLine('error', 'x', { reason: 'a\nb' }, NOW);
    expect(line.trimEnd().split('\n')).toHaveLength(1);
  });
});

describe('createShellLog', () => {
  it('writes each level through the file port with the clock of the log', () => {
    const lines: string[] = [];
    const log = createShellLog({ append: (line) => lines.push(line) }, () => NOW);
    log.info('a');
    log.warn('b', { n: 1 });
    log.error('c');
    expect(lines.map((line) => (JSON.parse(line) as { level: string }).level)).toEqual([
      'info',
      'warn',
      'error',
    ]);
  });

  it('drops a line the file cannot take, and never throws', () => {
    const lines: string[] = [];
    let full = true;
    const log = createShellLog({
      append: (line) => {
        if (full) throw new Error('disk full');
        lines.push(line);
      },
    });
    log.error('start-failed', { reason: 'x' });
    full = false;
    log.info('after');
    // the failed line is gone, and the log goes on with the next one
    expect(lines.map((line) => (JSON.parse(line) as { msg: string }).msg)).toEqual(['after']);
  });
});

describe('errorText', () => {
  it('reads the message of an error and the text of anything else', () => {
    expect(errorText(new Error('boom'))).toBe('boom');
    expect(errorText('plain')).toBe('plain');
  });
});
