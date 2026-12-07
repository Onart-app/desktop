import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { REQUEST, setupGeneration as setup } from '../../testing/generation-world.ts';

describe('generate.submit failures', () => {
  describe('failures', () => {
    it('ends a job failed with the code and kind, and runs the next one', async () => {
      let calls = 0;
      const { submit, settle, jobs, frames } = setup({
        fail: () => {
          calls += 1;
          return calls === 1
            ? new AppError('ENGINE_FAILED', 'Out of memory at node 7', {
                details: { kind: 'other' },
              })
            : undefined;
        },
      });

      await submit(REQUEST);
      await settle();

      expect(jobs.records[0]?.job).toMatchObject({
        state: 'failed',
        error: {
          code: 'ENGINE_FAILED',
          message: 'Out of memory at node 7',
          details: { kind: 'other' },
        },
      });
      expect(jobs.records[1]?.job.state).toBe('done');
      expect(frames.rows).toHaveLength(1);
    });

    it('retries an OOM once, after its parts moved to RAM, and records both attempts', async () => {
      let calls = 0;
      const { submit, settle, jobs, frames, engine, memory } = setup({
        fail: () => {
          calls += 1;
          return calls === 1
            ? new AppError('ENGINE_FAILED', 'Out of memory', { details: { kind: 'oom' } })
            : undefined;
        },
      });

      await submit({ ...REQUEST, seeds: [5] });
      await settle();

      expect(memory.asked.map((act) => act.act)).toEqual(['offload']);
      expect(engine.calls.runs).toHaveLength(2);
      expect(jobs.records[0]?.job).toMatchObject({ state: 'done', attempts: 2 });
      expect(frames.rows).toHaveLength(1);
    });

    it('fails a job that hits OOM twice, with the engine’s message and kind', async () => {
      const { submit, settle, jobs, engine } = setup({
        fail: () => new AppError('ENGINE_FAILED', 'Out of memory', { details: { kind: 'oom' } }),
      });

      await submit({ ...REQUEST, seeds: [5] });
      await settle();

      expect(engine.calls.runs).toHaveLength(2);
      expect(jobs.records[0]?.job).toMatchObject({
        state: 'failed',
        attempts: 2,
        error: { code: 'ENGINE_FAILED', message: 'Out of memory', details: { kind: 'oom' } },
      });
    });

    it('gives an ENGINE_FAILED without a kind the kind other', async () => {
      const { submit, settle, jobs } = setup({
        fail: () => new AppError('ENGINE_FAILED', 'bad node'),
      });

      await submit({ ...REQUEST, seeds: [5] });
      await settle();

      expect(jobs.records[0]?.job.error).toEqual({
        code: 'ENGINE_FAILED',
        message: 'bad node',
        details: { kind: 'other' },
      });
    });

    it('reports a bug as INTERNAL without its text, and to the logger hook', async () => {
      const { submit, settle, jobs, unexpected } = setup({ fail: () => new TypeError('secret') });

      await submit({ ...REQUEST, seeds: [5] });
      await settle();

      expect(jobs.records[0]?.job.error).toEqual({
        code: 'INTERNAL',
        message: 'The job failed unexpectedly',
      });
      expect(unexpected).toHaveLength(1);
    });

    it('lets ENGINE_UNAVAILABLE from the engine start fail the job with its message', async () => {
      const { submit, settle, jobs, engine } = setup();
      engine.ensureRunning = () =>
        Promise.reject(new AppError('ENGINE_UNAVAILABLE', 'the engine is not installed'));

      await submit({ ...REQUEST, seeds: [5] });
      await settle();

      expect(jobs.records[0]?.job).toMatchObject({
        state: 'failed',
        error: { code: 'ENGINE_UNAVAILABLE', message: 'the engine is not installed' },
      });
    });

    it('parks a job whose engine dropped under it in waiting_model, as a CUDA exit does', async () => {
      const { submit, settle, jobs } = setup({
        parts: [{ key: 'fake:0000000000000001', role: 'diffusion', class: 'UNETLoader' }],
        fail: () =>
          new AppError('ENGINE_UNAVAILABLE', 'the engine is not reachable: socket closed'),
      });

      await submit({ ...REQUEST, seeds: [5] });
      await settle();

      expect(jobs.records[0]?.job).toMatchObject({ state: 'waiting_model' });
    });
  });
});
