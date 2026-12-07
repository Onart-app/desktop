import { SKIP_REFUSAL } from '@onart/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { makeFakeQueue } from '../../testing/fake-queue.ts';
import { skipOnServer } from './skip-job.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(clearToasts);

describe('skipOnServer', () => {
  it('asks the studio to skip the job and says nothing: the frame arrives as any other', async () => {
    const queue = makeFakeQueue();
    await skipOnServer(queue.client, 'job_0000000001');
    expect(queue.calls.skip).toEqual(['job_0000000001']);
    expect(toasts).toHaveLength(0);
  });

  it('words a refusal by its reason, and a failure it does not know as a failed toast', async () => {
    const queue = makeFakeQueue();
    queue.skipRefusal = SKIP_REFUSAL.lastStep;
    await skipOnServer(queue.client, 'job_0000000001');
    expect(toasts.map((toast) => toast.text)).toEqual([
      w().web.features.queueActions.skipRefused.lastStep,
    ]);
    expect(toasts[0]?.failed).not.toBe(true);

    clearToasts();
    queue.skipRefusal = 'something-new';
    await skipOnServer(queue.client, 'job_0000000001');
    expect(toasts.map((toast) => toast.text)).toEqual([w().web.features.queueActions.skipFailed]);
    expect(toasts[0]?.failed).toBe(true);
  });
});
