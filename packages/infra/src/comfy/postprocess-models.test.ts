import { describe, expect, it } from 'vitest';

import { buildPostProcessJob } from './postprocess-graphs.ts';
import { POSTPROCESS_MODELS } from './postprocess-models.ts';

import type { EnginePostJob } from '@onart/contracts';

describe('POSTPROCESS_MODELS', () => {
  it('lists one pinned file for each procedure and for the preview decoder', () => {
    expect(POSTPROCESS_MODELS.map((m) => [m.kind, m.file, m.source.folder])).toEqual([
      ['upscale-2048', '4x_foolhardy_Remacri.pth', 'upscale_models'],
      ['cutout', 'ckpt_base.pth', 'background_removal'],
      ['preview-decoder', 'taeqi2_1_decoder.pth', 'vae_approx'],
    ]);
  });

  it('names the upscale model the graph loads', () => {
    const job = {
      jobId: 'job_0123456789',
      kind: 'upscale-2048',
      input: { name: 'a.png' },
      target: { width: 2048, height: 1024 },
    } as unknown as EnginePostJob;
    const graph = JSON.stringify(buildPostProcessJob(job).payload);
    const remacri = POSTPROCESS_MODELS.find((m) => m.kind === 'upscale-2048');
    expect(remacri).toBeDefined();
    expect(graph).toContain(`"model_name":"${remacri?.file ?? ''}"`);
  });
});
