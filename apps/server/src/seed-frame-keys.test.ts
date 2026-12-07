import { resolveModelFiles } from '@onart/contracts';
import { TEMPLATE_ENTRIES } from '@onart/comfy-template';
import { frameKey } from '@onart/core';
import { describe, expect, it } from 'vitest';

import type { ResolvedJob } from '@onart/contracts';

// A stored frame is found by its key: the shipped entries' manifests feed it (the version and every file's sha256), so a field added
// to a manifest that moved a key would orphan every frame made with it. The literals were computed by the code before models of
// his own files existed.

const keyOf = (id: string): string => {
  const entry = TEMPLATE_ENTRIES.find(({ manifest }) => manifest.id === id);
  if (entry === undefined) {
    throw new Error(`no shipped entry ${id}`);
  }
  const { manifest } = entry;
  const job: ResolvedJob = {
    jobId: 'job_0000000001',
    model: manifest.id,
    adapterVersion: `${manifest.version}+lock.26236627`,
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
    files: resolveModelFiles(manifest, {}),
  };
  return frameKey(job);
};

describe('the frame keys of the shipped entries', () => {
  it('keeps the keys of Qwen-Image 2.1 and SDXL', () => {
    expect(keyOf('qwen-image-2.1')).toBe(
      '6626e128249d27c8da8b807d5cd49969afb74f0c1e6a12a091f74b54f9f31f28',
    );
    expect(keyOf('sdxl-base')).toBe(
      '920bb1343fb242c290bd1c2db56c229340aaf516929a5077102399d251b6a350',
    );
  });
});
