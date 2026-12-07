import { AppError } from '@onart/contracts';

import { engineUnreachable } from './comfy-errors.ts';
import { comfyCall, comfyPostBytes } from './comfy-http.ts';

import type { EngineInput } from '@onart/contracts';
import type { EngineSupervisor } from '@onart/core';

// The client of the engine's in-memory pictures: our routes in
// `engines/comfy/custom_nodes/onart_ops/session.py`. A session job's graph ends in `OnartSaveMemory` and reads its
// inputs through `OnartLoadMemory` (`sessionGraph`); these two calls move the bytes in and out.

/**
 * Pops the oldest picture the prompt's `OnartSaveMemory` kept (`POST /onart/take/<prompt_id>`: a pop, so a second call
 * finds nothing), or undefined when it kept none (404).
 * @throws {AppError} `ENGINE_UNAVAILABLE` for any other answer.
 */
export const takePicture = async (
  port: number,
  promptId: string,
): Promise<Uint8Array | undefined> => {
  const answer = await comfyPostBytes(port, `/onart/take/${encodeURIComponent(promptId)}`);
  if (answer.status === 404) {
    return undefined;
  }
  if (answer.status !== 200) {
    throw engineUnreachable(`POST /onart/take answered ${String(answer.status)}`);
  }
  return answer.bytes;
};

/**
 * Keeps a job's input in the engine's memory under `key` (`POST /onart/stash`): the content name the graph's
 * `OnartLoadMemory` carries as its `image`. Stashing a key again replaces it.
 * @throws {AppError} `ENGINE_UNAVAILABLE` unless the engine answers 200 (a key that is not a plain file name is 400).
 */
const stashInput = async (port: number, key: string, bytes: Uint8Array): Promise<void> => {
  const answer = await comfyPostBytes(port, `/onart/stash?key=${encodeURIComponent(key)}`, bytes);
  if (answer.status !== 200) {
    throw engineUnreachable(`POST /onart/stash answered ${String(answer.status)}`);
  }
};

/**
 * Drops every picture and input the engine kept (`POST /onart/forget-memory { all: true }`) and its whole `/history`
 * (`POST /history { clear: true }`): a job's own forget keeps the prompt ids of only the latest jobs, so an older prompt's graph
 * (with the session's prompt text) would stay in the engine's memory past the session.
 * @throws {AppError} `ENGINE_UNAVAILABLE` unless the engine answers 200.
 */
const forgetAllMemory = async (port: number): Promise<void> => {
  const memory = await comfyCall(port, 'POST', '/onart/forget-memory', { all: true });
  if (memory.status !== 200) {
    throw engineUnreachable(`POST /onart/forget-memory answered ${String(memory.status)}`);
  }
  const history = await comfyCall(port, 'POST', '/history', { clear: true });
  if (history.status !== 200) {
    throw engineUnreachable(`POST /history answered ${String(history.status)}`);
  }
};

/**
 * Keeps a session job's inputs in the engine's memory (`stashInput`, each under its content name), in place of staging
 * files in `input\`: a retry stashes again, since the job's `forget` may have dropped them.
 * @throws {AppError} `INTERNAL` for an input that carries no bytes; `ENGINE_UNAVAILABLE` as `stashInput`.
 */
export const stashInputs = async (port: number, inputs: readonly EngineInput[]): Promise<void> => {
  for (const input of inputs) {
    if (input.bytes === undefined) {
      throw new AppError('INTERNAL', `the session input ${input.name} carries no bytes`);
    }
    await stashInput(port, input.name, input.bytes);
  }
};

/**
 * The ComfyUI engine's `forgetAll` over the supervisor (`Engine.forgetAll`): drops every untaken picture, every stashed input and the whole `/history`;
 * an engine that is not ready kept nothing (resolves).
 */
export const sessionOps = (supervisor: EngineSupervisor): { forgetAll(): Promise<void> } => ({
  forgetAll: async () => {
    const { state, port } = supervisor.status();
    if (state !== 'ready' || port === undefined) {
      // a session job stashes and takes only on a ready engine, and a process that is not ready (not started, loading, going
      // down, or dead after a failure) holds none of it: nothing to drop, and the session's end must not hang on a dead engine
      return;
    }
    await forgetAllMemory(port);
  },
});
