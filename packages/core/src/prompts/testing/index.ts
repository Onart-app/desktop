// The prompts module's fakes: a scripted fake LLM, its settings and the text of a message.

import type { LlmChatRequest, LlmClient, LlmSettings, LlmUsage } from '../application/ports.ts';
import type { LlmKnob } from '@onart/contracts';
import type { LlmMessage } from '../domain/messages.ts';

/** An LLM client that records its calls and answers from a script. */
export interface FakeLlm extends LlmClient {
  /** Every chat request, in order. */
  readonly chats: LlmChatRequest[];
  /** How often `models` was asked. */
  readonly modelCalls: { count: number };
}

/**
 * A scripted `LlmClient`: `chat` answers `reply` (a function sees the request), `models`
 * answers `models`. Give `fail` to make both throw it.
 */
export const makeFakeLlm = (script: {
  reply?: string | ((request: LlmChatRequest) => string);
  models?: string[];
  /** The knobs and pricing its `inspect` reports. */
  knobs?: LlmKnob[];
  priced?: boolean;
  /** What the server says the answered call cost (and its id): told to the request's `onUsage`. */
  usage?: LlmUsage;
  fail?: Error;
}): FakeLlm => {
  const chats: LlmChatRequest[] = [];
  const modelCalls = { count: 0 };
  return {
    chats,
    modelCalls,
    chat: (request) => {
      chats.push(request);
      if (script.fail) {
        return Promise.reject(script.fail);
      }
      const { reply = '' } = script;
      if (script.usage !== undefined) {
        request.onUsage?.(script.usage);
      }
      return Promise.resolve(typeof reply === 'function' ? reply(request) : reply);
    },
    models: () => {
      modelCalls.count += 1;
      return script.fail ? Promise.reject(script.fail) : Promise.resolve(script.models ?? []);
    },
    inspect: () =>
      script.fail
        ? Promise.reject(script.fail)
        : Promise.resolve({
            models: script.models ?? [],
            knobs: script.knobs ?? [],
            priced: script.priced === true,
          }),
  };
};

/** LLM settings with the studio's defaults; a test overrides what it checks. */
export const fakeLlmSettings = (overrides: Partial<LlmSettings> = {}): LlmSettings => ({
  baseUrl: 'http://127.0.0.1:8080/v1',
  temperature: 0.4,
  timeoutMs: 60_000,
  ...overrides,
});

/** The text of a message: its string, or the text parts of a message with a picture joined by newlines. */
export const messageText = ({ content }: LlmMessage): string =>
  typeof content === 'string'
    ? content
    : content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
