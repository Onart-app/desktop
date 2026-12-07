import { ManifestSchema, resolveModelFiles } from '@onart/contracts';
import { qwenImage21Manifest } from '@onart/contracts/fixtures/qwen-image-2-1';
import { describe, expect, it } from 'vitest';

import { frameKey } from './frame-key.ts';

import type { ResolvedJob } from '@onart/contracts';

// The key of a frame is what the user's stored frames are found by: a stored Qwen job keeps the key it had before models of his own
// existed (the literal below was computed by the code of that time), and a model of his own keys on its id and the content of its file.

const jobOf = (model: string, version: string, files: ResolvedJob['files']): ResolvedJob => ({
  jobId: 'job_0000000001',
  model,
  adapterVersion: version,
  mode: 't2i',
  profile: 'standard',
  prompt: 'a lighthouse',
  promptResolved: 'a lighthouse at dusk',
  negative: '',
  seed: 7,
  width: 1024,
  height: 1024,
  steps: 8,
  cfg: 1,
  sampler: 'euler',
  transparent: false,
  refs: [],
  loras: [],
  files,
});

describe('frame keys beside models of his own', () => {
  it('keeps the key of a stored Qwen job', () => {
    const manifest = ManifestSchema.parse(qwenImage21Manifest);
    const { id, version } = manifest;
    expect(frameKey(jobOf(id, version, resolveModelFiles(manifest, {})))).toBe(
      '581bf713d1c327a53db9629bd08228dbde3aaa8e67d406efbe276cebb7c3d2a8',
    );
  });

  it('keys a frame of an installed Hugging Face checkpoint on its id and the sha256 its download verified', () => {
    const files = { checkpoint: { variant: 'hub', sha256: 'e'.repeat(64) } };
    expect(frameKey(jobOf('hf-acme-finetune-0a1b2c3d', '1.0.0', files))).toBe(
      '6fa6c3115efe0c34fd3eb7d3248656344132164bb719348963ff48964a52b4ac',
    );
  });

  it('hashes the content of a file of his own: the same id and file give one key, a file changed in place another', () => {
    const files = (sha256: string) => ({ checkpoint: { variant: 'local', sha256 } });
    const key = frameKey(jobOf('local-mine-0a1b2c3d', '1.0.0', files('a'.repeat(64))));
    expect(frameKey(jobOf('local-mine-0a1b2c3d', '1.0.0', files('a'.repeat(64))))).toBe(key);
    expect(frameKey(jobOf('local-mine-0a1b2c3d', '1.0.0', files('b'.repeat(64))))).not.toBe(key);
  });
});
