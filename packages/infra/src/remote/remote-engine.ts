import { join } from 'node:path';

import { AppError, DOOR_REFUSAL, RemoteJobPayloadSchema } from '@onart/contracts';

import { forgetJobFiles, isJobOutput, JOB_OUTPUT_FOLDER } from '../comfy/forget-files.ts';
import { sweepOutputFolders } from '../comfy/stage-inputs.ts';
import { writeAtomic } from '../files/atomic-file.ts';

import type { EngineInput } from '@onart/contracts';
import type { Engine, EngineProgress, ImageTranscoder } from '@onart/core';

/** What the engine of a provider's models is given beside its calls. */
export interface RemoteFiles {
  /** The engine's own folder under the data folder: the pictures it fetches land in `output\onart\` there until a frame takes them. */
  readonly engineDir: string;
  /** Re-encodes the provider's picture (JPEG by default) as the PNG a frame is filed from. */
  readonly transcoder: Pick<ImageTranscoder, 'transcode'>;
}

/** One remote job as an engine reads it from the payload the adapter wrote. */
export interface RemoteCall {
  readonly jobId: string;
  readonly endpoint: string;
  readonly input: Record<string, unknown>;
  /** The pictures the job's adapter staged (the references of an edit), by the names its input refers to. */
  readonly inputs: readonly EngineInput[];
  /** What is left of this month's spend limit for the call (`EngineJob.spendLeft`); none when no limit is set. */
  readonly spendLeft?: number;
}

/** The engine's answer for a finished job. */
export type RemoteResult = Awaited<ReturnType<Engine['run']>>;

/** What a provider's call may do while it runs: end by `signal`, and report its progress (the request id once the provider has one). */
export interface RemoteRun {
  readonly signal: AbortSignal;
  readonly onProgress: (progress: EngineProgress) => void;
}

/** What `makeRemoteEngine` needs. */
export interface RemoteEngineOptions extends RemoteFiles {
  /** The id of the connection whose models this engine runs; it is the engine's kind. */
  readonly provider: string;
  /** One call to the provider: its picture filed (`fileRemotePicture`) and the facts of the run. A failure is a `PROVIDER_FAILED`. */
  readonly call: (call: RemoteCall, run: RemoteRun) => Promise<RemoteResult>;
}

/** The name of the node a remote job's picture comes from, as ComfyUI names the node that saves one. */
const saveNodeOf = (provider: string): string => provider;

/** Re-encodes the provider's picture as a PNG and files it in the engine's folder, where the job's frame is taken from. */
export const fileRemotePicture = async (
  files: RemoteFiles & { readonly provider: string },
  jobId: string,
  picture: Uint8Array,
): Promise<RemoteResult['outputs'][number]> => {
  const png = await files.transcoder.transcode({ source: picture, format: 'png' });
  const path = join(files.engineDir, 'output', JOB_OUTPUT_FOLDER, `${jobId}_00001_.png`);
  await writeAtomic(path, png);
  return { node: saveNodeOf(files.provider), path, folder: 'output' as const };
};

/** The temp name `writeAtomic` gives a picture while it is written: its own name and `.<8 hex>.part`. */
const PICTURE_TEMP_SUFFIX = /\.[0-9a-f]{8}\.part$/;

/**
 * Removes what a crash left in a remote engine's output folder (`<engineDir>\output\onart`): a picture {@link fileRemotePicture}
 * wrote that no frame took (a frame moves its file out, so any left is an orphan) and the temp name of one cut short. Only plain files
 * named `<jobId>_<NNNNN>_.png`, or that with the temp suffix, go: no other file, no folder, nothing outside the folder. Run at the studio's
 * start: only files last written before `bornBefore` (epoch ms, the moment this process started) go, so a job this run takes up keeps
 * its picture. Returns how many files went; a folder that is not there removes nothing.
 */
export const sweepRemoteOutputs = (engineDir: string, bornBefore: number): Promise<number> =>
  sweepOutputFolders(
    engineDir,
    (name) => isJobOutput(name.replace(PICTURE_TEMP_SUFFIX, '')),
    bornBefore,
  );

/**
 * The engine of the models that run on a provider's servers: no process, no parts, no GPU. `state()` always reads `stopped`
 * and `ensureRunning`, `free` and `stop` do nothing, so no stop of the studio touches it and it touches nothing of the local
 * engine. A procedure on a frame is never run here (`postProcess` refuses `remote-model`), and neither is a job of the anonymous
 * session: its pictures must not leave the PC. The provider's own call is `options.call`.
 */
export const makeRemoteEngine = (options: RemoteEngineOptions): Engine => ({
  kind: options.provider,
  ensureRunning: () => Promise.resolve(),
  run: (job, signal, onProgress) => {
    if (job.session === true) {
      return Promise.reject(
        new AppError('CONFLICT', 'nothing of the anonymous session goes to a provider', {
          details: { reason: DOOR_REFUSAL.cloudNotForSession },
        }),
      );
    }
    const payload = RemoteJobPayloadSchema.safeParse(job.payload);
    if (!payload.success) {
      return Promise.reject(
        new AppError(
          'INTERNAL',
          `the ${options.provider} engine cannot read the job: its payload is not {endpoint, input}`,
        ),
      );
    }
    return options.call(
      {
        jobId: job.jobId,
        inputs: job.inputs,
        ...(job.spendLeft === undefined ? {} : { spendLeft: job.spendLeft }),
        ...payload.data,
      },
      { signal, onProgress },
    );
  },
  postProcess: () =>
    Promise.reject(
      new AppError('CONFLICT', 'a procedure never runs on a provider’s server', {
        details: { reason: DOOR_REFUSAL.remoteModel },
      }),
    ),
  free: () => Promise.resolve(),
  stop: () => Promise.resolve(),
  state: () => ({ kind: options.provider, state: 'stopped', model: null }),
  parts: () => [],
  forget: (trace) => forgetJobFiles(options.engineDir, trace),
});
