import { llmModel } from './llm-catalog.ts';
import { fakeSettings } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { ParamsStudio } from './params-studio.ts';
import type { LlmInstalled } from '@onart/contracts';

type Stubs = Record<string, Record<string, unknown>>;

/** Makes `settings.get` of a parameters-panel studio answer `settings`, and adds `more` to its `llm` stubs. */
function answer(
  studio: ParamsStudio,
  settings: ReturnType<typeof fakeSettings>,
  more: Record<string, unknown> = {},
): void {
  const stubs = studio.client as unknown as Stubs;
  studio.client = {
    ...stubs,
    settings: { ...stubs.settings, get: () => Promise.resolve(structuredClone(settings)) },
    llm: { ...stubs.llm, ...more },
  } as unknown as StudioClient;
}

/**
 * Gives a parameters-panel studio a prompt helper the studio runs itself: `settings.get` says the «Асистент» section's source is the
 * studio's with `model` active, and `llm.installed` lists it. Returns the model, so a test can read its effective values.
 */
export function withHelperModel(
  studio: ParamsStudio,
  model: LlmInstalled = llmModel(),
): LlmInstalled {
  const base = fakeSettings();
  answer(
    studio,
    {
      ...base,
      llm: { ...base.llm, source: 'studio' as const, local: { active: model.id, models: {} } },
    },
    { installed: () => Promise.resolve({ models: [structuredClone(model)] }) },
  );
  return model;
}

/** Gives a parameters-panel studio another server for the helper (the «Асистент» section's source is `external`), at `temperature`. */
export function withExternalHelper(studio: ParamsStudio, temperature: number): void {
  const base = fakeSettings();
  answer(studio, {
    ...base,
    llm: { ...base.llm, source: 'external' as const, temperature },
  });
}
