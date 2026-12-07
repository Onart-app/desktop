import { ID_ALPHABET, ID_PREFIXES, ID_RANDOM_LENGTH } from '@onart/contracts';

import type { LlmTaskId } from '@onart/contracts';

/**
 * A fresh id for a call to the local LLM (`llm_` + 10 base32 characters). The SPA picks it and sends it with
 * `prompt.correct` / `prompt.describe` (`taskId`), so ✦ can tell its own task in `queue.status` from an
 * agent's. The alphabet has 32 characters, so each random byte maps to one without bias.
 */
export function newLlmTaskId(): LlmTaskId {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_RANDOM_LENGTH));
  const random = Array.from(bytes, (byte) => ID_ALPHABET.charAt(byte % ID_ALPHABET.length)).join(
    '',
  );
  return `${ID_PREFIXES.llmTask}_${random}`;
}
