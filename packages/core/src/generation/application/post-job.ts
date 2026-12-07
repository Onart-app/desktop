import { win32 } from 'node:path';

import { AppError, isLocalPostProcess } from '@onart/contracts';

import type { EnginePostJob, JobId, PostProcessWork, ResolvedJob } from '@onart/contracts';

/**
 * What a post-processing job hands its engine: the staged source, the output size, the helper model and whether the upscale degrids. One place for the run
 * (`run-job.ts`), the parts it loads (`parts-job.ts`) and the input it stages (`forget-job.ts`).
 * @throws {AppError} `INTERNAL` for a local procedure (`whiten`): it has no engine job.
 */
export const postJobOf = (
  jobId: JobId,
  resolved: ResolvedJob,
  work: PostProcessWork,
): EnginePostJob => {
  const { source, kind } = work;
  if (isLocalPostProcess(kind)) {
    throw new AppError('INTERNAL', `The procedure ${kind} runs with no engine`, {
      details: { kind },
    });
  }
  return {
    jobId,
    kind,
    // The staged name keeps the source's own extension: an imported source may be a JPEG or WebP.
    input: {
      name: `${source.sha256}${win32.extname(source.path).toLowerCase() || '.png'}`,
      sha256: source.sha256,
      source: source.path,
    },
    source: { width: source.width, height: source.height },
    target: { width: resolved.width, height: resolved.height },
    ...(resolved.transparent ? { transparent: true as const } : {}),
    ...(work.helper === undefined ? {} : { helper: work.helper }),
    ...(work.degrid === false ? { degrid: false as const } : {}),
  };
};
