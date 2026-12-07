import { z } from 'zod';

import {
  makeKeyed,
  MAY_BE_CHARGED,
  postOnce,
  providerFailureOf,
  withDetails,
} from './provider-wire.ts';

import type { AppError } from '@onart/contracts';
import type { DrawnPicture } from './provider-wire.ts';

/** Google's Gemini API (`https://generativelanguage.googleapis.com`): the one address the real client uses, with the user's key. */
export const GEMINI_URL = 'https://generativelanguage.googleapis.com';

/** How long the check of a key (`GET /v1beta/models`) may wait for the service: a person is waiting on the answer. */
const KEY_CHECK_MS = 15_000;

/** What the client needs; every effect is injected so a test runs on a fake server. */
export interface GeminiClientDeps {
  /** The API's address; the fake's in a test. */
  readonly baseUrl: string;
  /** The key, read at every call (a change is live); undefined or empty when none is stored. Never logged, never in an error, never in a URL. */
  readonly key: () => string | undefined;
  /** `fetch`; a test hands the fake server's. */
  readonly fetch: typeof fetch;
}

/** One call to a model: its id (`gemini-3-pro-image`) and the JSON body `generateContent` takes, the references already base64. */
export interface GeminiRequest {
  readonly model: string;
  readonly body: Readonly<Record<string, unknown>>;
}

/** The client of Google's Gemini API (`x-goog-api-key: …`). */
export interface GeminiClient {
  /**
   * Draws one picture: the one POST (`generateContent`), never retried and never aborted by a cancel. The picture comes inline, base64.
   * @throws {AppError} `PROVIDER_FAILED`: `refused` for a blocked call, `rate-limit` for 429, `auth` for a refused key, `other` for an answer with no picture.
   */
  readonly draw: (request: GeminiRequest) => Promise<DrawnPicture>;
  /**
   * Asks the service about the key (`GET /v1beta/models?pageSize=1`, within a short time): it resolves for a key the service accepts.
   * @throws {AppError} `PROVIDER_FAILED` with the reason `auth` for a key the service refuses (400 naming `API_KEY_INVALID`, 401 or 403).
   */
  readonly check: (signal: AbortSignal) => Promise<void>;
}

const AnswerSchema = z.looseObject({
  responseId: z.string().min(1).max(200).optional(),
  promptFeedback: z.looseObject({ blockReason: z.string().optional() }).optional(),
  candidates: z
    .array(
      z.looseObject({
        finishReason: z.string().optional(),
        content: z
          .looseObject({
            parts: z
              .array(
                z.looseObject({
                  inlineData: z.looseObject({ data: z.string().min(1).optional() }).optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

/** The reasons a candidate ended that mean the provider's filter stopped the call. */
const STOPPED = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'RECITATION',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
  'IMAGE_RECITATION',
]);

type Answer = z.infer<typeof AnswerSchema>;

/** The base64 of the first part of a candidate that holds inline data. */
const inlinePicture = (candidate: NonNullable<Answer['candidates']>[number] | undefined) =>
  candidate?.content?.parts?.find((part) => part.inlineData?.data !== undefined)?.inlineData?.data;

/** The failure of a success answer that holds no picture: the service accepted the call, so it may have been charged. */
const unanswered = (error: AppError, requestId: string | undefined): AppError =>
  withDetails(error, {
    [MAY_BE_CHARGED]: true,
    ...(requestId === undefined ? {} : { requestId }),
  });

/** What stopped a call, as a line: a blocked prompt or a candidate that ended in a filter's word; none when nothing stopped it. */
const stoppedBy = (blocked: string | undefined, ended: string | undefined): string | undefined => {
  if (blocked !== undefined && blocked !== '' && blocked !== 'BLOCK_REASON_UNSPECIFIED') {
    return `the prompt was blocked: ${blocked}`;
  }
  return ended !== undefined && STOPPED.has(ended) ? `the call was stopped: ${ended}` : undefined;
};

/**
 * The picture of an answer: the first part of the first candidate that holds inline data. A blocked prompt or a candidate that ended in a
 * filter's word is the content refusal, an answer with no picture (`NO_IMAGE`, `IMAGE_OTHER`, or none at all) a failure.
 */
const drawnOf = (answer: unknown): DrawnPicture => {
  const parsed: Answer = AnswerSchema.safeParse(answer).data ?? {};
  const candidate = parsed.candidates?.[0];
  const stopped = stoppedBy(parsed.promptFeedback?.blockReason, candidate?.finishReason);
  const base64 = inlinePicture(candidate);
  if (stopped !== undefined) {
    throw unanswered(providerFailureOf('gemini', 'refused', stopped), parsed.responseId);
  }
  if (base64 === undefined) {
    throw unanswered(
      providerFailureOf('gemini', 'other', 'no picture came back'),
      parsed.responseId,
    );
  }
  return { requestId: parsed.responseId, base64, url: undefined };
};

/**
 * Builds the client of Google's Gemini API. The key goes in `x-goog-api-key` of a request to the API's own address and nowhere else:
 * never in the URL.
 */
export const makeGeminiClient = (deps: GeminiClientDeps): GeminiClient => {
  const keyed = makeKeyed({
    ...deps,
    provider: 'gemini',
    wire: 'gemini',
    statusReasons: { 403: 'auth' },
  });
  return {
    draw: async ({ model, body }) =>
      drawnOf(
        (
          await postOnce(keyed, {
            path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            body,
          })
        ).body,
      ),
    check: async (signal) => {
      await keyed('GET', '/v1beta/models?pageSize=1', { signal, timeoutMs: KEY_CHECK_MS });
    },
  };
};
