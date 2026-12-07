import { afterEach, describe, expect, it } from 'vitest';

import { CLIENT_HEADER } from '@onart/contracts';

import {
  fakeStudio,
  inputsOf,
  QUICK_SECOND,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { FRAME, job } from '../testing/fixtures.ts';
import { toToolResult } from './result.ts';
import { testTool } from './testing/tool-context.ts';
import { JOBS_FIELDS, runJobs } from './tools/jobs.ts';

afterEach(stopFakeStudio);

const TURN = 'trn_0123456789';
const JOB = 'job_0123456789';

const studio = (jobs: (call: number) => unknown = () => [job()]) =>
  fakeStudio(
    studioRoutes({
      '/rpc/jobs/list': (_input, call) => jobs(call),
      '/rpc/jobs/get': () => job(),
      '/rpc/jobs/cancel': () => ({ cancelled: [JOB] }),
      '/rpc/jobs/skip': () => ({ stepsDone: 12, stepsTotal: 25 }),
      '/rpc/frames/get': () => FRAME,
    }),
  );

describe('jobs', () => {
  it('lists the jobs with the filters onart jobs takes', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runJobs({ turn: TURN, state: 'running', limit: 5 }, tool);
    expect(outcome).toMatchObject({ result: { jobs: [{ id: JOB }] } });
    expect(inputsOf('/rpc/jobs/list')).toEqual([{ turnId: TURN, states: ['running'], limit: 5 }]);
    expect(seen[0]?.headers[CLIENT_HEADER]).toBe('mcp');
  });

  it('lists only the jobs that have not ended with active', async () => {
    const { tool } = testTool(await studio());
    await runJobs({ active: true }, tool);
    expect(inputsOf('/rpc/jobs/list')).toEqual([
      { states: ['queued', 'waiting_gpu', 'waiting_model', 'starting', 'running'] },
    ]);
  });

  it('gets one job', async () => {
    const { tool } = testTool(await studio());
    expect(await runJobs({ action: 'get', id: JOB }, tool)).toMatchObject({
      result: { jobs: [{ id: JOB }] },
    });
    expect(inputsOf('/rpc/jobs/get')).toEqual([{ id: JOB }]);
  });

  it('waits for a turn and returns its concise frames as done', async () => {
    const { tool } = testTool(await studio());
    const outcome = await runJobs({ action: 'wait', turn: TURN }, tool);
    expect(outcome).toMatchObject({
      result: { status: 'done', turnId: TURN, frames: [{ id: FRAME.id }] },
    });
  });

  it('answers NOT_FOUND for a turn the studio knows nothing of', async () => {
    const { tool } = testTool(await studio(() => []));
    expect(await runJobs({ action: 'wait', turn: TURN }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('is a success with status running when the wait runs out, and resumable', async () => {
    const { tool } = testTool(await studio(() => [job({ state: 'running' })]), QUICK_SECOND);
    const outcome = await runJobs({ action: 'wait', turn: TURN, wait_timeout_s: 1 }, tool);
    expect(toToolResult(outcome, 'jobs')).toMatchObject({
      structuredContent: { status: 'running', turnId: TURN, jobs: [{ id: JOB, state: 'running' }] },
    });
  });

  it('cancels one job or every live job of a turn', async () => {
    const { tool } = testTool(await studio());
    expect(await runJobs({ action: 'cancel', id: JOB }, tool)).toMatchObject({
      result: { cancelled: [JOB] },
    });
    await runJobs({ action: 'cancel', turn: TURN }, tool);
    expect(inputsOf('/rpc/jobs/cancel')).toEqual([{ id: JOB }, { turnId: TURN }]);
  });

  it('skips one running job, and refuses a skip without an id before any call', async () => {
    const { tool } = testTool(await studio());
    expect(await runJobs({ action: 'skip', id: JOB }, tool)).toMatchObject({
      result: { stepsDone: 12, stepsTotal: 25 },
    });
    expect(inputsOf('/rpc/jobs/skip')).toEqual([{ id: JOB }]);
    seen.length = 0;
    expect(await runJobs({ action: 'skip' }, tool)).toMatchObject({ exitCode: 1 });
    expect(seen).toHaveLength(0);
  });

  it('refuses cancel with both or neither of id and turn, before any call', async () => {
    const { tool } = testTool(await studio());
    const inputs: Parameters<typeof runJobs>[0][] = [
      { action: 'cancel' },
      { action: 'cancel', id: JOB, turn: TURN },
    ];
    for (const input of inputs) {
      expect(await runJobs(input, tool)).toMatchObject({
        exitCode: 1,
        error: { code: 'INVALID_INPUT' },
      });
    }
    expect(seen).toHaveLength(0);
  });

  it('refuses a field outside its action, and a required one that is missing, for every row', async () => {
    const { tool } = testTool(await studio());
    const fields = {
      id: JOB,
      turn: TURN,
      active: true,
      state: 'running',
      limit: 3,
      wait_timeout_s: 5,
    } as const;
    for (const [action, row] of Object.entries(JOBS_FIELDS)) {
      const takes = [...(row.required ?? []), ...(row.optional ?? [])];
      for (const [field, value] of Object.entries(fields).filter(
        ([field]) => !takes.includes(field),
      )) {
        const outcome = await runJobs({ action: action as 'list', [field]: value }, tool);
        expect(outcome, `${action} ${field}`).toMatchObject({
          exitCode: 1,
          error: { code: 'INVALID_INPUT' },
        });
      }
    }
    expect(await runJobs({ action: 'get' }, tool)).toMatchObject({
      error: { message: expect.stringContaining('needs "id"') as unknown },
    });
    expect(await runJobs({ action: 'wait' }, tool)).toMatchObject({
      error: { message: expect.stringContaining('needs "turn"') as unknown },
    });
    expect(seen).toHaveLength(0);
  });
});
