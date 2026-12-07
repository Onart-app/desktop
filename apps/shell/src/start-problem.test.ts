import { describe, expect, it } from 'vitest';

import { classifyLaunch } from './start-problem.ts';

const noTail = (): Promise<string> => Promise.reject(new Error('the log must not be read'));
const tail = (): Promise<string> => Promise.resolve('LOG');

describe('classifyLaunch', () => {
  it('takes the last line of stdout, so a banner before the JSON does not matter', async () => {
    const stdout = 'noise\n{"state":"running","pid":7}\n';
    expect(
      await classifyLaunch({ exitCode: 0, stdout, stderr: '', timedOut: false }, 9240, noTail),
    ).toEqual({ kind: 'started' });
  });

  it('is not a success when the exit code is not 0, whatever stdout says', async () => {
    const stdout = '{"state":"running","pid":7}\n';
    const verdict = await classifyLaunch(
      { exitCode: 1, stdout, stderr: '', timedOut: false },
      9240,
      tail,
    );
    expect(verdict).toMatchObject({ kind: 'problem', problem: { kind: 'failed', logTail: 'LOG' } });
  });

  it('falls back to the port it was asked about when the details name none', async () => {
    const stdout = JSON.stringify({
      error: { code: 'CONFLICT', message: 'm', details: { reason: 'port-held' } },
    });
    expect(
      await classifyLaunch({ exitCode: 1, stdout, stderr: '', timedOut: false }, 9240, noTail),
    ).toEqual({
      kind: 'problem',
      problem: { kind: 'port-held', port: 9240, pid: undefined, exePath: undefined },
    });
  });

  it('keeps the launcher’s message for an error without a known reason', async () => {
    const stdout = JSON.stringify({ error: { code: 'INVALID_INPUT', message: 'bad flag' } });
    expect(
      await classifyLaunch({ exitCode: 1, stdout, stderr: '', timedOut: false }, 9240, tail),
    ).toEqual({
      kind: 'problem',
      problem: { kind: 'failed', message: 'bad flag', logTail: 'LOG' },
    });
  });

  it('says what it knows when stdout is garbage', async () => {
    const verdict = await classifyLaunch(
      { exitCode: 3, stdout: '<html>', stderr: '', timedOut: false },
      9240,
      tail,
    );
    expect(verdict).toMatchObject({
      problem: { kind: 'failed', message: expect.stringContaining('exit code 3') as string },
    });
  });
});
