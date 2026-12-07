// The adapters of the models that run on fal's servers: rows as data, one pure `buildJob`. The server lists them in
// its registry, joined with the local ones, while fal's key is stored.
import fluxDev from '../rows/fal-flux-1-dev.json' with { type: 'json' };

import { makeFalAdapter } from './adapter.ts';
import { bflAdapters } from './bfl-adapter.ts';
import { geminiAdapters } from './gemini-adapter.ts';
import { higgsfieldAdapters } from './higgsfield-adapter.ts';
import { ideogramAdapters } from './ideogram-adapter.ts';
import { openAiImagesAdapters } from './openai-images-adapter.ts';
import { replicateAdapters } from './replicate-adapter.ts';
import { runwareAdapters } from './runware-adapter.ts';

import type { ModelAdapter } from '@onart/contracts';

export { bflAdapters } from './bfl-adapter.ts';
export { geminiAdapters } from './gemini-adapter.ts';
export { higgsfieldAdapters } from './higgsfield-adapter.ts';
export { ideogramAdapters } from './ideogram-adapter.ts';
export { openRouterAdapters } from './openrouter-adapter.ts';
export { openAiCompatibleAdapters, openAiImagesAdapters } from './openai-images-adapter.ts';
export { replicateAdapters } from './replicate-adapter.ts';
export { runwareAdapters } from './runware-adapter.ts';

/** The rows of fal's models, `fal-flux-1-dev` first. */
export const FAL_ROWS: readonly unknown[] = [fluxDev];

/** The adapter of each row of {@link FAL_ROWS}. */
export const falAdapters = (): ModelAdapter[] => FAL_ROWS.map((row) => makeFalAdapter(row));

/** The adapters of the models that run on a server a row is enough to describe: fal's, the services on the OpenAI images wire, Black Forest Labs', Google Gemini's, Ideogram's, Runware's, Replicate's, then Higgsfield's. */
export const rowAdapters = (): ModelAdapter[] => [
  ...falAdapters(),
  ...openAiImagesAdapters(),
  ...bflAdapters(),
  ...geminiAdapters(),
  ...ideogramAdapters(),
  ...runwareAdapters(),
  ...replicateAdapters(),
  ...higgsfieldAdapters(),
];
