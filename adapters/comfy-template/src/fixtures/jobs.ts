import { engineSamplingOf, resolveModelFiles, withEngineSampling } from '@onart/contracts';

import { TEMPLATE_OBJECT_INFO } from '../index.ts';

import type { Manifest, ResolvedFiles, ResolvedJob } from '@onart/contracts';

/** The manifest as `models.list` offers it on the pinned engine: every sampler and scheduler of its node list after the ones that suit it. */
export function offeredManifest(manifest: Manifest): Manifest {
  const names = engineSamplingOf(TEMPLATE_OBJECT_INFO);
  return names === undefined ? manifest : withEngineSampling(manifest, names);
}

/**
 * A resolved job as core would hand it to an entry's adapter: the standard profile's size and steps, the manifest's defaults, the
 * default variant of every role (or the `files` given). Shared by the entries' golden tests and the importer's `validate`.
 */
export function defaultJob(
  manifest: Manifest,
  options: { files?: ResolvedFiles; prompt?: string; negative?: string } = {},
): ResolvedJob {
  const standard = manifest.profiles.standard;
  const prompt = options.prompt ?? 'a lighthouse on a cliff at dusk';
  const files = options.files ?? resolveModelFiles(manifest);
  return {
    jobId: 'job_0000000001',
    model: manifest.id,
    adapterVersion: `${manifest.version}+fixture`,
    mode: 't2i',
    profile: 'standard',
    prompt,
    promptResolved: prompt,
    negative: options.negative ?? manifest.defaults.negative ?? '',
    seed: 1234,
    width: standard.longSide,
    height: standard.longSide,
    steps: standard.steps ?? manifest.defaults.steps,
    cfg: manifest.defaults.cfg,
    ...(manifest.defaults.sampler === undefined ? {} : { sampler: manifest.defaults.sampler }),
    ...(manifest.defaults.scheduler === undefined
      ? {}
      : { scheduler: manifest.defaults.scheduler }),
    transparent: false,
    refs: [],
    loras: [],
    ...(files === undefined ? {} : { files }),
  };
}
