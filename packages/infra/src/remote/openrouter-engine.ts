import { makePaidCallEngine } from './paid-call-engine.ts';
import { referenceMime, splitReferences, stagedReferences } from './remote-references.ts';

import type { OpenRouterClient } from './openrouter-client.ts';
import type { RemoteFiles } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeOpenRouterEngine` needs. */
export interface OpenRouterEngineOptions extends RemoteFiles {
  readonly client: OpenRouterClient;
}

/**
 * The engine of the models that run on OpenRouter's servers: one request that draws (`makePaidCallEngine`), never repeated. The
 * pictures an edit refers to go in the request as `input_references`, each a data address.
 */
export const makeOpenRouterEngine = (options: OpenRouterEngineOptions): Engine =>
  makePaidCallEngine({
    provider: 'openrouter',
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    draw: async (call) => {
      const { input, names } = splitReferences(call.input);
      const references = await stagedReferences('openrouter', call, names);
      return options.client.generate(
        references.length === 0
          ? input
          : {
              ...input,
              input_references: references.map((one) => ({
                type: 'image_url',
                image_url: {
                  url: `data:${referenceMime(one.name)};base64,${Buffer.from(one.bytes).toString('base64')}`,
                },
              })),
            },
      );
    },
    picture: options.client.picture,
  });
