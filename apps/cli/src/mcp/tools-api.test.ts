import { afterEach, describe, expect, it } from 'vitest';

import { pathPairFromWindows } from '@onart/contracts';

import {
  fakeStudio,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { job, PROJECT } from '../testing/fixtures.ts';
import { testTool } from './testing/tool-context.ts';
import { apiChangeTool, apiReadTool } from './tools/api.ts';

afterEach(stopFakeStudio);

const ASSET = {
  id: 'ast_0123456789',
  projectId: PROJECT.id,
  sha256: 'b'.repeat(64),
  name: 'a.png',
  format: 'png',
  width: 8,
  height: 8,
  path: pathPairFromWindows('E:\\out\\_refs\\a.png'),
  createdAt: '2026-10-16T10:00:00.000Z',
};

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/jobs/list': () => [job()],
      '/rpc/assets/import': () => ASSET,
      '/rpc/queue/pause': () => ({}),
    }),
  );

describe('api_read', () => {
  it('lists the procedures of a group, reads one with its input, and sends a change to api_change', async () => {
    const { tool } = testTool(await studio());
    expect(apiReadTool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    const listed = await apiReadTool.run({ procedure: 'list', group: 'frames' }, tool);
    const rows = (listed as { result: { procedures: { procedure: string }[] } }).result.procedures;
    expect(rows.map((row) => row.procedure)).toContain('frames.get');
    expect(rows.every((row) => row.procedure.startsWith('frames.'))).toBe(true);
    expect(seen).toHaveLength(0);

    const read = await apiReadTool.run({ procedure: 'jobs.list', input: { limit: 2 } }, tool);
    expect(read).toMatchObject({ exitCode: 0, result: { result: [{ id: 'job_0123456789' }] } });
    expect(inputsOf('/rpc/jobs/list')).toEqual([{ limit: 2 }]);
    expect(apiReadTool.callAction?.({ procedure: 'jobs.list' } as never)).toBe('api.jobs.list');

    const change = await apiReadTool.run({ procedure: 'queue.pause' }, tool);
    expect(change).toMatchObject({
      exitCode: 1,
      error: { message: expect.stringContaining('api_change') as unknown },
    });
    expect(seen).toHaveLength(1);
  });
});

describe('api_change', () => {
  it("changes with an absolute path translated, refuses a relative one and a read, the user's procedures too", async () => {
    const { tool } = testTool(await studio());
    expect(apiChangeTool.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
    });
    const input = { projectId: PROJECT.id };
    const done = await apiChangeTool.run(
      { procedure: 'assets.import', input: { ...input, path: '/mnt/e/refs/a.png' } },
      tool,
    );
    expect(done).toMatchObject({ exitCode: 0, result: { result: { id: 'ast_0123456789' } } });
    expect(inputsOf('/rpc/assets/import')).toEqual([{ ...input, path: 'E:\\refs\\a.png' }]);

    const refused = [
      await apiChangeTool.run(
        { procedure: 'assets.import', input: { ...input, path: 'a.png' } },
        tool,
      ),
      await apiChangeTool.run({ procedure: 'jobs.list' }, tool),
      await apiChangeTool.run(
        { procedure: 'frames.dragFile', input: { id: 'frm_0000000000' } },
        tool,
      ),
    ];
    expect(refused).toMatchObject([
      { exitCode: 1, error: { message: expect.stringContaining('absolute path') as unknown } },
      { exitCode: 1, error: { message: expect.stringContaining('api_read') as unknown } },
      { exitCode: 1, error: { code: 'FORBIDDEN' } },
    ]);
    expect(seen).toHaveLength(1);
  });

  it('carries a request with a base and its painted area to the helper, the same input as `onart prompt write --area`', async () => {
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({ '/rpc/prompt/correct': () => ({ positive: 'Add a tea set.' }) }),
      ),
    );
    const pictures = [{ role: 'base', image: 'frm_0123456789', area: 'ast_0000000042' }];
    const done = await apiChangeTool.run(
      {
        procedure: 'prompt.correct',
        input: { positive: '', instruction: 'add a tea set', pictures },
      },
      tool,
    );
    expect(done).toMatchObject({ exitCode: 0, result: { result: { positive: 'Add a tea set.' } } });
    expect(inputsOf('/rpc/prompt/correct')).toEqual([
      { positive: '', instruction: 'add a tea set', pictures },
    ]);
  });

  it('serves `prompt.detail`: the agent’s brief reaches the helper as the instruction and the areas come back by their bounds', async () => {
    const bounds = { x: 1, y: 2, width: 300, height: 200 };
    const { tool } = testTool(
      await fakeStudio(
        studioRoutes({ '/rpc/prompt/detail': () => ({ areas: [{ bounds, positive: 'a car' }] }) }),
      ),
    );
    const input = { frameId: 'frm_0123456789', mask: 'ast_0000000042', instruction: 'cars' };

    const done = await apiChangeTool.run({ procedure: 'prompt.detail', input }, tool);

    expect(done).toMatchObject({
      exitCode: 0,
      result: { result: { areas: [{ bounds, positive: 'a car' }] } },
    });
    expect(inputsOf('/rpc/prompt/detail')).toEqual([input]);
  });
});
