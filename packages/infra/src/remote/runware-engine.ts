import { makePaidCallEngine } from './paid-call-engine.ts';
import { referenceMime, splitReferences, stagedReferences } from './remote-references.ts';

import type { RemoteCall, RemoteFiles } from './remote-engine.ts';
import type { RunwareClient, RunwareRequest } from './runware-client.ts';
import type { Engine } from '@onart/core';

/** What `makeRunwareEngine` needs. */
export interface RunwareEngineOptions extends RemoteFiles {
  readonly client: RunwareClient;
}

/**
 * The task a job sends: the model (the endpoint), the adapter's input as it stands and the staged reference names replaced by the
 * pictures themselves as data URIs under `inputs.referenceImages`. A picture that cannot be read ends the job before anything is sent.
 * @throws {AppError} `PROVIDER_FAILED` `other` for a picture that cannot be read.
 */
const requestOf = async (call: RemoteCall): Promise<RunwareRequest> => {
  const { input, names } = splitReferences(call.input);
  const staged = await stagedReferences('runware', call, names);
  return {
    task: {
      model: call.endpoint,
      ...input,
      ...(staged.length === 0
        ? {}
        : {
            inputs: {
              referenceImages: staged.map(
                (one) =>
                  `data:${referenceMime(one.name)};base64,${Buffer.from(one.bytes).toString('base64')}`,
              ),
            },
          }),
    },
  };
};

/**
 * The engine of Runware's models: one POST a frame with the picture's delivery in its answer, the picture fetched at once and filed as a
 * PNG (`makePaidCallEngine`). The references go as data URIs in the task's own field.
 */
export const makeRunwareEngine = (options: RunwareEngineOptions): Engine =>
  makePaidCallEngine({
    provider: 'runware',
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    draw: async (call) => options.client.draw(await requestOf(call)),
    picture: options.client.picture,
  });
