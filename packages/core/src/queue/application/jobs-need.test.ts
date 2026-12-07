import { describe, expect, it } from 'vitest';

import { jobsNeed } from './jobs-need.ts';

import type { JobRepository } from './ports.ts';

const SHA = (char: string): string => char.repeat(64);

/** A job repository holding these records, by state: only `list` and `findRecord` are read. */
const jobsWith = (records: Record<string, { state: string; record: object }>): JobRepository =>
  ({
    list: ({ states }: { states?: readonly string[] }) =>
      Object.entries(records)
        .filter(([, one]) => states?.includes(one.state) === true)
        .map(([id]) => ({ id })),
    findRecord: (id: string) => records[id]?.record,
  }) as unknown as JobRepository;

describe('jobsNeed', () => {
  it('collects the files, LoRAs and post-processing models of the jobs that have not ended', () => {
    const needs = jobsNeed(
      jobsWith({
        queued: {
          state: 'queued',
          record: {
            resolved: {
              model: 'flux',
              files: { diffusion: { variant: 'int8', sha256: SHA('1') } },
              loras: [{ name: 'hf\\o\\r\\a.safetensors', sha256: SHA('2'), strength: 1 }],
            },
          },
        },
        pp: {
          state: 'running',
          record: {
            resolved: { model: 'upscale', loras: [] },
            postprocess: { kind: 'upscale-2048' },
          },
        },
        done: {
          state: 'done',
          record: {
            resolved: {
              model: 'old',
              files: { vae: { variant: 'x', sha256: SHA('3') } },
              loras: [],
            },
          },
        },
      }),
    );
    expect([...needs.shas].sort()).toEqual([SHA('1'), SHA('2')]);
    expect([...needs.loraNames]).toEqual(['hf\\o\\r\\a.safetensors']);
    expect([...needs.postprocess]).toEqual(['upscale-2048']);
    // only a generation names its image model: a post-processing job's source model is no preview's
    expect([...needs.models]).toEqual(['flux']);
  });
});
