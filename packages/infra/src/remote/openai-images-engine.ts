import { makePaidCallEngine } from './paid-call-engine.ts';
import { splitReferences, stagedReferences } from './remote-references.ts';

import type { OpenAiImagesClient } from './openai-images-client.ts';
import type { RemoteFiles } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeOpenAiImagesEngine` needs. */
export interface OpenAiImagesEngineOptions extends RemoteFiles {
  /** The id of the service whose models this engine runs (`openai`, `together`, `recraft`): the engine's kind. */
  readonly provider: string;
  readonly client: OpenAiImagesClient;
}

/**
 * The engine of a service on the OpenAI images wire: a call with references is an edit (`/images/edits`), any other a text to image
 * (`/images/generations`); either is one request, never repeated (`makePaidCallEngine`).
 */
export const makeOpenAiImagesEngine = (options: OpenAiImagesEngineOptions): Engine =>
  makePaidCallEngine({
    provider: options.provider,
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    draw: async (call) => {
      const { input, names } = splitReferences(call.input);
      return names.length === 0
        ? options.client.generate(input)
        : options.client.edit(input, await stagedReferences(options.provider, call, names));
    },
    picture: options.client.picture,
  });
