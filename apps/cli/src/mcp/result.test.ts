import {
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  exitCodeForError,
  pathPairFromWindows,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { FRAME } from '../testing/fixtures.ts';
import {
  MAX_RESULT_CHARS,
  capResult,
  conciseFrame,
  hintFor,
  shapeTurn,
  toToolResult,
} from './result.ts';

import type { CliFailure } from '../failure.ts';
import type { CliOutcome } from '../studio-call.ts';
import type { ErrorCode, ExitCode, Frame } from '@onart/contracts';

const failure = (
  code: CliFailure['error']['code'],
  exitCode: ExitCode,
  details?: Record<string, unknown>,
  message = 'm',
): CliFailure => ({
  exitCode,
  error: { code, message, ...(details && { details }) },
});

const ok = (result: object): CliOutcome => ({ exitCode: EXIT_CODES.ok, result, note: '' });

const text = (result: ReturnType<typeof toToolResult>): string => {
  const block = result.content[0];
  return block?.type === 'text' ? block.text : '';
};

describe('toToolResult: success', () => {
  it('carries the same JSON as text and as structuredContent', () => {
    const result = toToolResult(ok({ a: 1, nested: { b: [1, 2] } }), 'studio');
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(text(result))).toEqual(result.structuredContent);
    expect(result.structuredContent).toEqual({ a: 1, nested: { b: [1, 2] } });
  });
});

describe('toToolResult: failures', () => {
  const codes = Object.values<ErrorCode>(ERROR_CODES);

  it('turns every error code into isError with its code and a hint of its exit class', () => {
    expect(codes.length).toBeGreaterThan(0);
    for (const code of codes) {
      const exitCode = exitCodeForError(code);
      const result = toToolResult(failure(code, exitCode, { x: 1 }, 'the message'), 'generate');
      expect(result.isError, code).toBe(true);
      expect(text(result), code).toBe(
        `${code}: the message
Hint: ${hintFor(failure(code, exitCode, { x: 1 }, 'the message'))}`,
      );
      expect(result.structuredContent, code).toEqual({
        error: { code, message: 'the message', details: { x: 1 }, exitCode },
      });
    }
  });

  it('gives each exit class its own hint', () => {
    const hint = (
      code: Parameters<typeof failure>[0],
      exit: ExitCode,
      details?: Record<string, unknown>,
      message?: string,
    ) => hintFor(failure(code, exit, details, message));
    expect(hint('INVALID_INPUT', 1)).toMatch(/Fix the call/);
    expect(hint('CONFLICT', 1, undefined, 'frames are moving')).toMatch(/wait for the user/);
    expect(hint('GPU_BUSY', 2)).toMatch(/report it to the user/);
    expect(hint(CLI_ERROR_CODES.STUDIO_UNREACHABLE, 4)).toMatch(/ask the user to start Onart/);
    expect(hint(CLI_ERROR_CODES.NO_ANSWER, 6)).toMatch(/may be queued.*never submit it again/);
    expect(hint(CLI_ERROR_CODES.STUDIO_UNREACHABLE, 4, { turnId: 'trn_0123456789' })).toMatch(
      /jobs \{action: "wait"/,
    );
    expect(hint('CANCELLED', 5)).toMatch(/cancelled the jobs/);
    expect(hint(CLI_ERROR_CODES.WRONG_NODE, 10)).toMatch(/Report it/);
  });

  it('keeps the frames of a failed turn as concise frames', () => {
    const result = toToolResult(
      failure('ENGINE_FAILED', 2, { turnId: 'trn_0123456789', frames: [FRAME] }),
      'generate',
    );
    const frames = (result.structuredContent as { error: { details: { frames: unknown[] } } }).error
      .details.frames;
    expect(frames).toEqual([conciseFrame(FRAME)]);
  });
});

describe('toToolResult: a wait that ran out', () => {
  const timedOut = (details: Record<string, unknown>): CliFailure =>
    failure(CLI_ERROR_CODES.WAIT_TIMED_OUT, EXIT_CODES.waitTimedOut, details);

  it('is a success with status running, the turn and the jobs', () => {
    const result = toToolResult(
      timedOut({
        turnId: 'trn_0123456789',
        jobs: [{ id: 'job_0123456789', state: 'running' }],
        projectId: 'prj_0123456789',
        threadId: 'thr_0123456789',
      }),
      'generate',
    );
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({
      status: 'running',
      turnId: 'trn_0123456789',
      jobs: [{ id: 'job_0123456789', state: 'running' }],
      projectId: 'prj_0123456789',
      threadId: 'thr_0123456789',
    });
  });

  it('leaves the project and thread out when the call had none (jobs wait)', () => {
    const result = toToolResult(timedOut({ turnId: 'trn_0123456789', jobs: [] }), 'jobs');
    expect(result.structuredContent).not.toHaveProperty('projectId');
    expect(result.structuredContent).not.toHaveProperty('threadId');
  });

  it('is status timeout with lastSeq for feed', () => {
    const result = toToolResult(timedOut({ lastSeq: 41 }), 'feed');
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({ status: 'timeout', lastSeq: 41 });
  });
});

describe('shapeTurn', () => {
  it('shapes a finished wait as done with concise frames', () => {
    const shaped = shapeTurn(
      ok({
        turnId: 'trn_0123456789',
        warnings: ['w'],
        jobs: [{}],
        frames: [FRAME],
        projectId: 'prj_0123456789',
      }),
    );
    expect(shaped).toMatchObject({
      result: {
        status: 'done',
        turnId: 'trn_0123456789',
        warnings: ['w'],
        projectId: 'prj_0123456789',
        frames: [conciseFrame(FRAME)],
      },
    });
    expect('result' in shaped && shaped.result).not.toHaveProperty('jobs');
  });

  it('shapes a submit that was not waited for as queued', () => {
    const shaped = shapeTurn(
      ok({
        projectId: 'p',
        threadId: 't',
        turnId: 'trn_0123456789',
        jobIds: ['j'],
        cached: [],
        warnings: [],
      }),
    );
    expect(shaped).toMatchObject({
      result: { status: 'queued', jobIds: ['j'], turnId: 'trn_0123456789' },
    });
  });

  it('passes other results through', () => {
    const outcome = ok({ cancelled: [] });
    expect(shapeTurn(outcome)).toBe(outcome);
  });
});

describe('conciseFrame', () => {
  it('names the image file and carries both path forms and the generation fields', () => {
    expect(conciseFrame(FRAME)).toEqual({
      id: 'frm_0123456789',
      name: 'coin_qwen21_s7.png',
      projectId: FRAME.projectId,
      threadId: FRAME.threadId,
      turnId: 'trn_0123456789',
      parentId: null,
      width: 1024,
      height: 1024,
      status: 'active',
      comment: null,
      path: pathPairFromWindows('E:\\out\\main\\coin_qwen21_s7.png'),
      seed: 7,
      model: 'qwen-image-2.1',
      profile: 'standard',
    });
  });

  it('leaves seed, model and profile out of an imported frame', () => {
    const imported = {
      origin: 'imported',
      id: FRAME.id,
      key: FRAME.key,
      imageSha256: FRAME.imageSha256,
      projectId: FRAME.projectId,
      threadId: FRAME.threadId,
      turnId: FRAME.turnId,
      author: 'user',
      mode: 'import',
      width: 10,
      height: 20,
      transparent: false,
      parentId: null,
      warnings: [],
      createdAt: FRAME.createdAt,
      files: FRAME.files,
      status: 'active',
      vote: 'dislike',
      comment: 'nice',
    } satisfies Frame;
    const concise = conciseFrame(imported);
    expect(concise).not.toHaveProperty('seed');
    expect(concise).not.toHaveProperty('model');
    expect(concise).not.toHaveProperty('profile');
    expect(concise).toMatchObject({ vote: 'dislike', comment: 'nice' });
  });
});

describe('the size cap', () => {
  const big = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `frm_${String(index)}`,
      pad: 'x'.repeat(200),
    }));

  it('leaves a result that fits as it is', () => {
    const value = { frames: big(3) };
    expect(capResult(value)).toBe(value);
  });

  it('cuts the longest list from its end and says so', () => {
    const value = { jobs: big(10), frames: big(1000), nextCursor: 'c' };
    const result = toToolResult(ok(value), 'frames');
    const capped = result.structuredContent as {
      frames: { id: string }[];
      jobs: unknown[];
      truncated: boolean;
      hint: string;
    };
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(text(result).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(capped.truncated).toBe(true);
    expect(capped.hint).toMatch(/smaller limit/);
    expect(capped).not.toHaveProperty('nextCursor');
    expect(capped.jobs).toHaveLength(10);
    expect(capped.frames.length).toBeGreaterThan(100);
    expect(capped.frames[0]?.id).toBe('frm_0');
    expect(JSON.parse(text(result))).toEqual(capped);
  });

  it('cuts a page of a hub list and drops its next, which would skip the cut rows', () => {
    const capped = capResult({ items: big(1000), total: 1000, next: 1000 });
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(capped).not.toHaveProperty('next');
  });

  it('cuts the lists in the details of a failure too', () => {
    const result = toToolResult(failure('ENGINE_FAILED', 2, { frames: big(1000) }), 'generate');
    expect(JSON.stringify(result.structuredContent).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    expect(result.structuredContent).toMatchObject({ truncated: true });
  });
});
