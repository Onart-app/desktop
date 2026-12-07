import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { failureKindOfOutput, withFailureKind } from './failure.ts';

describe('failureKindOfOutput', () => {
  it.each([
    [
      'network',
      "fatal: unable to access 'https://github.com/x.git/': Could not resolve host: github.com",
    ],
    [
      'network',
      'error: Failed to fetch: `https://pypi.org/simple/torch/`\n  Caused by: error sending request',
    ],
    [
      'disk-full',
      'error: failed to write file: There is not enough space on the disk. (os error 112)',
    ],
    ['blocked', 'error: failed to remove file `x.dll`: Access is denied. (os error 5)'],
    [
      'blocked',
      'failed to rename: The process cannot access the file because it is being used by another process. (os error 32)',
    ],
    [
      'runtime-missing',
      'OSError: [WinError 126] The specified module could not be found. Error loading "torch\\lib\\fbgemm.dll" or one of its dependencies.',
    ],
    ['runtime-missing', 'ImportError: DLL load failed while importing _C'],
  ])('reads %s from what a tool printed', (kind, output) => {
    expect(failureKindOfOutput(output)).toBe(kind);
  });

  it('reads a full drive before a network word in the same output', () => {
    expect(failureKindOfOutput('timed out writing: No space left on device')).toBe('disk-full');
  });

  it('names nothing for output it does not know', () => {
    expect(failureKindOfOutput('error: exit code 1')).toBeUndefined();
  });
});

describe('withFailureKind', () => {
  it('turns a Node error that names a full drive or a folder that cannot be written into a typed failure', () => {
    const full = withFailureKind(Object.assign(new Error('write failed'), { code: 'ENOSPC' }));
    expect(full).toBeInstanceOf(AppError);
    expect(full).toMatchObject({ code: 'ENGINE_FAILED', details: { why: 'disk-full' } });

    expect(withFailureKind(Object.assign(new Error('denied'), { code: 'EPERM' }))).toMatchObject({
      details: { why: 'blocked' },
    });
  });

  it('leaves an AppError and an error of no known code as they are', () => {
    const typed = new AppError('INVALID_INPUT', 'refused');
    const plain = new Error('boom');
    expect(withFailureKind(typed)).toBe(typed);
    expect(withFailureKind(plain)).toBe(plain);
  });
});
