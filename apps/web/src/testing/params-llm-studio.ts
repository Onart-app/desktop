import { QWEN_ID, gemmaModel, llmModel, stoppedServer } from './llm-catalog.ts';
import { fakeLlmStudio } from './llm-studio.ts';
import { fakeParamsStudio } from './params-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { LlmStudio } from './llm-studio.ts';
import type { ParamsStudio } from './params-studio.ts';

/** A parameters-panel studio that also answers the helper's procedures (`settings.get` / `set`, `llm.installed` / `server`). */
export interface ParamsLlmStudio extends ParamsStudio {
  /** The «Асистент» studio behind those procedures: its `sets` are every `llm` patch of a `settings.set`. */
  llm: LlmStudio;
}

/**
 * `fakeParamsStudio` with the procedures of `fakeLlmStudio` grafted onto its client: the studio's own Qwen is the helper (stopped), with
 * Gemma beside it, so the panel's «Асистент» cell has something to choose from.
 */
export function fakeParamsLlmStudio(): ParamsLlmStudio {
  const params = fakeParamsStudio();
  const llm = fakeLlmStudio();
  llm.installed = [llmModel(), gemmaModel()];
  llm.settings = {
    ...llm.settings,
    llm: { ...llm.settings.llm, source: 'studio', local: { active: QWEN_ID, models: {} } },
  };
  llm.server = stoppedServer();
  const theirs = llm.gallery.studio.client as unknown as Record<string, unknown>;
  params.client = {
    ...params.client,
    llm: theirs.llm,
    settings: theirs.settings,
  } as unknown as StudioClient;
  return Object.assign(params, { llm });
}
