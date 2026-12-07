import { readdir, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { JobIdSchema } from '@onart/contracts';

import type { EngineTrace } from '@onart/core';

/**
 * The folder under `output\` a job's save node writes to, its files named `<jobId>_<NNNNN>_.png`: the `filename_prefix`
 * `onart/<jobId>` every adapter and post-process graph sets, and the stub engine follows.
 */
export const JOB_OUTPUT_FOLDER = 'onart';

/** `<jobId>_<NNNNN>_.png`: the name a job's save node gives a frame; the group is the id, to be proven a job id. */
const JOB_OUTPUT_NAME = /^(job_[^_]+)_\d{5,}_\.png$/;

/** Whether `name` is a file of the job `jobId` in the output folder (the one place that knows how the files are named). */
const isOutputOfJob = (name: string, jobId: string): boolean => name.startsWith(`${jobId}_`);

/** Whether `name` is a file some job's save node wrote into the output folder: its shape, with a real job id in it. */
export const isJobOutput = (name: string): boolean => {
  const jobId = JOB_OUTPUT_NAME.exec(name)?.[1];
  return jobId !== undefined && JobIdSchema.safeParse(jobId).success;
};

const gone = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';

/** Removes one file; one already gone is no failure. */
const removeFile = async (path: string): Promise<void> => {
  try {
    await unlink(path);
  } catch (error) {
    if (!gone(error)) {
      throw error;
    }
  }
};

/** The names in `dir`; none when it does not exist. */
const namesIn = async (dir: string): Promise<string[]> => {
  try {
    return await readdir(dir);
  } catch (error) {
    if (gone(error)) {
      return [];
    }
    throw error;
  }
};

/**
 * Removes what one job left in an engine's folders under `engineDir` (`Engine.forget`): the staged inputs
 * `trace.inputs` names (plain names only), every file in `output\onart\` its save node named after its id, and the files
 * the engine reported for it (`reported`, each already proven inside its folder by `engineFilePath`). Nothing else: no
 * folder, and no file of another job.
 */
export const forgetJobFiles = async (
  engineDir: string,
  trace: EngineTrace,
  reported: readonly string[] = [],
): Promise<void> => {
  const inputDir = join(engineDir, 'input');
  for (const name of trace.inputs) {
    if (basename(name) === name && !name.startsWith('.')) {
      await removeFile(join(inputDir, name));
    }
  }
  const outputDir = join(engineDir, 'output', JOB_OUTPUT_FOLDER);
  for (const name of await namesIn(outputDir)) {
    if (isOutputOfJob(name, trace.jobId)) {
      await removeFile(join(outputDir, name));
    }
  }
  for (const path of reported) {
    await removeFile(path);
  }
};
