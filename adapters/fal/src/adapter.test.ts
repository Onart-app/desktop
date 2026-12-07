import { checkAdapter, RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { FAL_ROWS, falAdapters } from './index.ts';

import type { EngineJob } from '@onart/contracts';

/** The payload says the size it asks, so the check compares sizes exactly. */
const outputSize = (job: EngineJob) => {
  const { image_size: size } = RemoteJobPayloadSchema.parse(job.payload).input as {
    image_size: { width: number; height: number };
  };
  return size;
};

describe('the adapters of fal', () => {
  it('lists fal-flux-1-dev first, a remote model with no files and no LoRA', () => {
    const [first] = falAdapters();
    expect(first?.manifest).toMatchObject({
      id: 'fal-flux-1-dev',
      engine: 'fal',
      remote: { provider: 'fal', endpoint: 'fal-ai/flux/dev' },
    });
    expect(first?.manifest).not.toHaveProperty('sources');
    expect(first?.manifest).not.toHaveProperty('loras');
  });

  it('holds the adapter contract for every mode and profile of every row, and builds only {endpoint, input}', () => {
    falAdapters().forEach((adapter, index) => {
      expect(checkAdapter(adapter, FAL_ROWS[index], { outputSize })).toEqual([]);
    });
  });
});
