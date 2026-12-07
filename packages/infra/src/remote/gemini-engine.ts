import { makePaidCallEngine } from './paid-call-engine.ts';
import { providerFailureOf } from './provider-wire.ts';
import { referenceMime, splitReferences, stagedReferences } from './remote-references.ts';

import type { GeminiClient, GeminiRequest } from './gemini-client.ts';
import type { RemoteCall, RemoteFiles } from './remote-engine.ts';
import type { Engine } from '@onart/core';

/** What `makeGeminiEngine` needs. */
export interface GeminiEngineOptions extends RemoteFiles {
  readonly client: GeminiClient;
}

/** The text of an input field, empty when it holds none. */
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The request a job sends: one user turn holding the prompt, then each staged reference as inline base64 data, and the image-only
 * generation config (the aspect ratio and size tier the adapter named, the seed). A picture that cannot be read ends the job before
 * anything is sent.
 * @throws {AppError} `PROVIDER_FAILED` `other` for a picture that cannot be read.
 */
const requestOf = async (call: RemoteCall): Promise<GeminiRequest> => {
  const { input, names } = splitReferences(call.input);
  const references = await stagedReferences('gemini', call, names);
  return {
    model: call.endpoint,
    body: {
      contents: [
        {
          role: 'user',
          parts: [
            { text: textOf(input.prompt) },
            ...references.map((one) => ({
              inlineData: {
                mimeType: referenceMime(one.name),
                data: Buffer.from(one.bytes).toString('base64'),
              },
            })),
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: input.aspectRatio, imageSize: input.imageSize },
        ...(input.seed === undefined ? {} : { seed: input.seed }),
      },
    },
  };
};

/**
 * The engine of Google Gemini's models: one `generateContent` POST a frame, never repeated (`makePaidCallEngine`); the picture comes
 * inline, so nothing is fetched after it. The references go as inline base64 parts of the one turn.
 */
export const makeGeminiEngine = (options: GeminiEngineOptions): Engine =>
  makePaidCallEngine({
    provider: 'gemini',
    engineDir: options.engineDir,
    transcoder: options.transcoder,
    draw: async (call) => options.client.draw(await requestOf(call)),
    picture: () =>
      Promise.reject(providerFailureOf('gemini', 'other', 'the answer names no address')),
  });
