import { TEMPLATE_ADAPTERS } from '@onart/comfy-template';

import type { ModelAdapter } from '@onart/contracts';

/** The id of the entry the server's tests take as the real model: it ships with the app like every other entry. */
const QWEN_ENTRY = 'qwen-image-2.1';

/** The shipped Qwen-Image 2.1 entry as an adapter, for the worlds and tests that need a real model to run on. */
export const qwenImage21Adapter: ModelAdapter = (() => {
  const adapter = TEMPLATE_ADAPTERS.find(({ manifest }) => manifest.id === QWEN_ENTRY);
  if (adapter === undefined) {
    throw new Error(`the shipped entries hold no "${QWEN_ENTRY}"`);
  }
  return adapter;
})();
