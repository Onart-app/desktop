import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it } from 'vitest';

import { createStudioQueries } from '../shared/api/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { applyEvent } from './event-cache.ts';

import type { GalleryMoveStatus } from '@onart/contracts';

const AT = '2026-10-17T10:00:00.000Z';
const folders = { from: 'E:\\out', to: 'F:\\New' };

function setup() {
  const orpc = createStudioQueries(fakeFoldersStudio().gallery.studio.client);
  const queryClient = new QueryClient();
  const key = orpc.gallery.status.key({ type: 'query' });
  const watched = [
    orpc.projects.key(),
    orpc.workspaces.key(),
    orpc.frames.key(),
    orpc.turns.key(),
    orpc.settings.key(),
  ];
  for (const watchedKey of watched) {
    queryClient.setQueryData(watchedKey, []);
  }
  return { orpc, queryClient, key, watched };
}

const event = (data: GalleryMoveStatus) => ({ id: 1, type: 'gallery.move', at: AT, data }) as never;

describe('applyEvent: gallery.move', () => {
  it('writes every state into gallery.status, a progress tick without refetching anything', () => {
    const { orpc, queryClient, key, watched } = setup();
    const moving: GalleryMoveStatus = {
      state: 'moving',
      ...folders,
      phase: 'copying',
      files: 10,
      filesDone: 3,
      bytes: 100,
      bytesDone: 30,
    };
    applyEvent(queryClient, orpc, event(moving));
    expect(queryClient.getQueryData(key)).toEqual(moving);
    for (const watchedKey of watched) {
      expect(queryClient.getQueryState(watchedKey)?.isInvalidated).toBe(false);
    }
  });

  it('does not refetch for a failed move: no row changed', () => {
    const { orpc, queryClient, key, watched } = setup();
    const failed: GalleryMoveStatus = {
      state: 'failed',
      ...folders,
      reason: 'x',
      cause: 'copy',
      copied: 1,
    };
    applyEvent(queryClient, orpc, event(failed));
    expect(queryClient.getQueryData(key)).toEqual(failed);
    expect(queryClient.getQueryState(watched[0] ?? [])?.isInvalidated).toBe(false);
  });

  it('invalidates the projects, frames, turns and settings when the move is done', () => {
    const { orpc, queryClient, key, watched } = setup();
    const done: GalleryMoveStatus = {
      state: 'done',
      ...folders,
      projects: 2,
      files: 5,
      bytes: 9,
      stayed: 0,
    };
    applyEvent(queryClient, orpc, event(done));
    expect(queryClient.getQueryData(key)).toEqual(done);
    for (const watchedKey of watched) {
      expect(queryClient.getQueryState(watchedKey)?.isInvalidated).toBe(true);
    }
  });
});
