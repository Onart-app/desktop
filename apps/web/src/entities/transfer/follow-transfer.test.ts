import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { followTransfer } from './queries.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { TransferStatus } from '@onart/contracts';

const FILE = { win: 'D:\\Move\\Onart-gallery.zip', wsl: '/mnt/d/Move/Onart-gallery.zip' };
const ended = (act: 'export' | 'import'): TransferStatus => ({
  state: 'done',
  act,
  file: FILE,
  bytes: 10,
  frames: 2,
  workspaces: 1,
  skipped: 0,
});

describe('a transfer.status event', () => {
  it('writes where the act stands, and an import that ended reads the gallery again with no block open', () => {
    const base = makeFakeStudio().client as unknown as Record<string, unknown>;
    const transfer = { status: vi.fn(), galleryContents: vi.fn() };
    const orpc = createStudioQueries({ ...base, transfer } as unknown as StudioClient);
    const queryClient = new QueryClient();
    const statusKey = orpc.transfer.status.key({ type: 'query' });
    const spacesKey = orpc.workspaces.list.key({ type: 'query' });
    const framesKey = orpc.frames.list.key({ type: 'query' });
    queryClient.setQueryData(spacesKey, []);
    queryClient.setQueryData(framesKey, { pages: [], pageParams: [] });
    const stale = () =>
      [spacesKey, framesKey].map((key) => queryClient.getQueryState(key)?.isInvalidated);

    const running: TransferStatus = {
      state: 'running',
      act: 'import',
      file: FILE,
      bytes: 10,
      bytesDone: 4,
    };
    followTransfer(queryClient, orpc, running);
    expect(queryClient.getQueryData(statusKey)).toEqual(running);
    followTransfer(queryClient, orpc, ended('export'));
    expect(stale()).toEqual([false, false]);

    followTransfer(queryClient, orpc, ended('import'));
    expect(queryClient.getQueryData(statusKey)).toEqual(ended('import'));
    expect(stale()).toEqual([true, true]);
  });
});
