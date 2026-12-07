import { QueryClient } from '@tanstack/vue-query';
import { afterEach, describe, expect, it } from 'vitest';

import { createStudioQueries } from '../shared/api/index.ts';
import { showSide } from '../shared/lib/index.ts';
import { makeFakeQueue } from '../testing/fake-queue.ts';
import { rereadOnSideSwitch } from './side-switch.ts';

afterEach(() => {
  showSide('normal');
});

describe('rereadOnSideSwitch', () => {
  it('drops the queue and memory the other side read, and marks the rest stale, because the events of the side left never came', () => {
    const orpc = createStudioQueries(makeFakeQueue().client);
    const queryClient = new QueryClient();
    const queueKey = orpc.queue.status.key({ type: 'query' });
    const framesKey = orpc.projects.key({ type: 'query' });
    queryClient.setQueryData(queueKey, { running: null });
    queryClient.setQueryData(framesKey, [{ id: 'prj_a' }]);
    const stop = rereadOnSideSwitch(queryClient, orpc);

    showSide('session');

    expect(queryClient.getQueryData(queueKey)).toBeUndefined();
    expect(queryClient.getQueryState(framesKey)?.isInvalidated).toBe(true);
    stop();
  });
});
