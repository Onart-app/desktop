import { afterEach, describe, expect, it } from 'vitest';

import { useStarterAsk } from '../../../entities/llm/index.ts';
import { demoLlmStudio } from '../../../testing/llm-studio.ts';
import { mountHooks } from '../../../testing/hook-app.ts';
import { llmFile, llmRepo, QWEN_REPO } from '../../../testing/llm-catalog.ts';
import { until } from '../../../testing/until.ts';
import { useStarterAssistant } from './use-starter-assistant.ts';

import type { MountedHooks } from '../../../testing/hook-app.ts';
import type { LlmStudio } from '../../../testing/llm-studio.ts';

const QUANT = 'Qwen3.5-4B-GGUF-Q6_K.gguf';
let mounted:
  | MountedHooks<ReturnType<typeof useStarterAssistant> & { ask: ReturnType<typeof useStarterAsk> }>
  | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** A studio that runs its own models, whose shortlist holds the Qwen repo, and the window's assistant mounted over it. */
async function openWindow(): Promise<LlmStudio> {
  const repo = llmRepo(QWEN_REPO, {
    curated: { order: 0 },
    recommended: llmFile(QUANT, { recommended: true }),
  });
  const studio = demoLlmStudio([repo]);
  studio.settings = {
    ...studio.settings,
    llm: {
      ...studio.settings.llm,
      source: 'studio',
      local: { models: {} },
    },
  };
  mounted = mountHooks(studio.gallery.studio.client, () => ({
    ...useStarterAssistant(),
    ask: useStarterAsk(),
  }));
  await until(() => {
    expect(mounted?.api.part.value).not.toBeNull();
  });
  return studio;
}

describe('the first run offers the assistant', () => {
  it('asks the studio for the recommended quant only on a press, and reports its size in bytes', async () => {
    const studio = await openWindow();
    expect(studio.downloads, 'opening the window downloads nothing').toEqual([]);
    expect(mounted?.api.part.value?.bytes).toBeGreaterThan(0);
    expect(mounted?.api.ask.asked).toBe(false);
    await mounted?.api.start();
    expect(studio.downloads).toEqual([{ repo: QWEN_REPO, path: QUANT }]);
    // the press asks the app to choose the file once it lands; the window chooses nothing itself
    expect(mounted?.api.ask.asked).toBe(true);
    expect(studio.sets).toEqual([]);
  });
});
