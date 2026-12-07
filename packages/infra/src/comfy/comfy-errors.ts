import { AppError } from '@onart/contracts';

import { parsePromptRejection } from './comfy-messages.ts';

import type { ExecutionErrorData } from './comfy-messages.ts';
import type { EngineFailedDetails } from '@onart/contracts';

const OOM = /OutOfMemoryError|out of memory|Allocation on device/i;
const CUDA = /CUDA error|cudaError|CUBLAS_STATUS|CUDNN_STATUS|AcceleratorError|device-side assert/i;
const MAX_REASON = 240;

/**
 * Why a node failed, for the retry policy: `oom` (unload and retry once), `cuda` (a
 * sticky CUDA error: restart the engine and retry once), else `other`. OOM wins over CUDA:
 * torch reports "CUDA out of memory" too. `not-loaded` is a held loader that met a
 * part no longer in `_held` (`OnartNotLoaded`): the job waits for the model, it does not fail.
 */
const failureKind = (
  exceptionType: string,
  exceptionMessage: string,
): EngineFailedDetails['kind'] => {
  const text = `${exceptionType}\n${exceptionMessage}`;
  if (text.includes('OnartNotLoaded')) {
    return 'not-loaded';
  }
  if (OOM.test(text)) {
    return 'oom';
  }
  return CUDA.test(text) ? 'cuda' : 'other';
};

/** The first non-empty of the texts, else the fallback (empty strings count as missing). */
const firstText = (texts: (string | undefined)[], fallback: string): string =>
  texts.find((text) => text !== undefined && text !== '') ?? fallback;

const firstLine = (text: string): string => {
  const line =
    text
      .split(/\r?\n/)
      .find((part) => part.trim() !== '')
      ?.trim() ?? '';
  return line.length > MAX_REASON ? `${line.slice(0, MAX_REASON - 1)}…` : line;
};

/** `execution_error` → one human line and `ENGINE_FAILED` with `details.kind`. */
export const executionFailure = (data: ExecutionErrorData): AppError => {
  const exceptionType = data.exception_type ?? '';
  const exceptionMessage = data.exception_message ?? '';
  const kind = failureKind(exceptionType, exceptionMessage);
  const where = `${data.node_type ?? 'a node'} (node ${data.node_id ?? '?'})`;
  const message =
    kind === 'oom'
      ? `the GPU ran out of memory in ${where}`
      : `${where} failed: ${firstText([firstLine(exceptionMessage), exceptionType], 'unknown error')}`;
  return new AppError('ENGINE_FAILED', message, {
    details: {
      kind,
      ...(data.node_id === undefined ? {} : { node: data.node_id }),
      ...(data.node_type === undefined ? {} : { nodeType: data.node_type }),
      ...(exceptionType === '' ? {} : { exceptionType }),
    },
  });
};

/** One node's first validation error: `<class> (node <id>): <details or message>`. */
const nodeReason = (
  nodeId: string,
  node: {
    class_type?: string | undefined;
    errors: { message?: string | undefined; details?: string | undefined }[];
  },
): string => {
  const first = node.errors[0];
  return `${node.class_type ?? 'node'} (node ${nodeId}): ${firstText([first?.details, first?.message], 'invalid')}`;
};

/**
 * A 400 from `POST /prompt` (the graph failed validation, e.g. a model file is missing):
 * `ENGINE_FAILED` (kind `other`) naming the first bad node and why.
 */
export const promptRejected = (body: unknown): AppError => {
  const rejection = parsePromptRejection(body);
  const [nodeId, node] = Object.entries(rejection.node_errors ?? {})[0] ?? [];
  const reason =
    node === undefined
      ? firstText([rejection.error?.message], 'unknown reason')
      : nodeReason(nodeId ?? '?', node);
  return new AppError('ENGINE_FAILED', `the engine refused the graph: ${firstLine(reason)}`, {
    details: {
      kind: 'other',
      reason: rejection.error?.type ?? 'invalid_prompt',
      ...(nodeId === undefined ? {} : { node: nodeId }),
    },
  });
};

/** The engine did not answer or the connection broke: `ENGINE_UNAVAILABLE`. */
export const engineUnreachable = (what: string, cause?: unknown): AppError =>
  new AppError('ENGINE_UNAVAILABLE', `the engine is not reachable: ${what}`, { cause });

/**
 * A running prompt the engine stopped reporting on (the watchdog): `ENGINE_UNAVAILABLE` with `details.kind` `silent`, which
 * core's recovery tells from an engine that died, since this one may only be slow.
 */
export const engineSilent = (seconds: number): AppError =>
  new AppError(
    'ENGINE_UNAVAILABLE',
    `the engine is not reachable: no message for ${String(seconds)} s`,
    { details: { kind: 'silent' } },
  );

/**
 * A prompt the engine still lists but that sent no word past the stall bound: `ENGINE_FAILED` with `details.kind` `stalled` and the
 * whole minutes it was quiet (at least one). The engine is alive, so core's recovery leaves it running.
 */
export const engineStalled = (silentMs: number): AppError => {
  const minutes = Math.max(1, Math.round(silentMs / 60_000));
  return new AppError(
    'ENGINE_FAILED',
    `the engine worked on one step for ${String(minutes)} min with no word`,
    { details: { kind: 'stalled', minutes } },
  );
};

/** The error of a job its caller stopped (`CANCELLED`). */
export const cancelled = (): AppError => new AppError('CANCELLED', 'the job was cancelled');
