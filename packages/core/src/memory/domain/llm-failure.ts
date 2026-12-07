import { LLM_START_FAILURES } from '@onart/contracts';

import type { LlmStartFailure } from '@onart/contracts';

/** The server's own words for a failed start (the window reads «out of memory» and «cuda» in them). */
const START_FAILURE_WORDS: Readonly<Record<LlmStartFailure, string>> = {
  'out-of-memory': 'out of memory while the model loaded',
  'unknown-architecture': 'llama.cpp does not know this model',
  'broken-file': 'the model file is broken',
  vision: 'the vision projector would not load',
  'ports-busy': 'the ports are busy',
  timeout: 'the server did not start in time',
  crashed: 'llama-server crashed',
  other: 'llama-server failed',
};

/** True for a reason the reading of llm.log can give. */
const isStartFailure = (value: unknown): value is LlmStartFailure =>
  typeof value === 'string' && (LLM_START_FAILURES as readonly string[]).includes(value);

/**
 * The message of a helper failure: the cause read from llm.log in words (so the row can name it), else the state the
 * server reports.
 */
export const llmFailureMessage = (reason: unknown, fallback: string): string =>
  isStartFailure(reason) ? START_FAILURE_WORDS[reason] : fallback;
