import { afterEach, describe, expect, it } from 'vitest';

import { useStarterAsk } from '../entities/llm/index.ts';
import { demoLlmStudio } from '../testing/llm-studio.ts';
import { mountHooks } from '../testing/hook-app.ts';
import { llmFile, llmRepo, QWEN_REPO } from '../testing/llm-catalog.ts';
import { until } from '../testing/until.ts';
import { useStarterAssistantWatch } from './starter-assistant-watch.ts';

import type { MountedHooks } from '../testing/hook-app.ts';
import type { LlmStudio } from '../testing/llm-studio.ts';

const QUANT = 'Qwen3.5-4B-GGUF-Q6_K.gguf';
let mounted: MountedHooks<ReturnType<typeof useStarterAsk>> | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/**
 * The app's watch over a studio whose shortlist holds the Qwen repo. No first-run window is mounted: its press is the store's `asked`,
 * which the test sets (or not) as the window's `start` does.
 */
function openApp(active?: string): LlmStudio {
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
      local: { ...(active === undefined ? {} : { active }), models: {} },
    },
  };
  mounted = mountHooks(studio.gallery.studio.client, () => {
    useStarterAssistantWatch();
    return useStarterAsk();
  });
  return studio;
}

/** The window's press; the app's lists then read the shortlist. */
async function press(): Promise<void> {
  if (mounted === undefined) {
    throw new Error('the app is not open');
  }
  mounted.api.asked = true;
  await until(() => {
    const lists = mounted?.queryClient
      .getQueryCache()
      .findAll()
      .filter((query) => JSON.stringify(query.queryKey).includes('hubList'));
    expect(lists?.some((query) => query.state.status === 'success')).toBe(true);
  });
}

/** The file arrives and the studio's lists are read again, as the events of the app do. */
async function land(studio: LlmStudio): Promise<void> {
  studio.finish(QWEN_REPO, QUANT);
  await mounted?.queryClient.invalidateQueries();
}

describe('the app chooses the starter assistant', () => {
  it('when its file lands with the window gone, and loads nothing', async () => {
    const studio = openApp();
    await press();
    await land(studio);
    await until(() => {
      expect(studio.sets).toHaveLength(1);
    });
    expect(studio.sets[0]?.source).toBe('studio');
    expect(studio.sets[0]?.local?.active).toMatch(new RegExp(`${QUANT}$`));
    expect(studio.restarts).toBe(0);
    expect(mounted?.api.asked).toBe(false);
  });

  it('never replaces an assistant that is already chosen', async () => {
    const studio = openApp('mine.gguf');
    await press();
    await land(studio);
    await mounted?.queryClient.invalidateQueries();
    expect(studio.sets).toEqual([]);
  });

  it('chooses nothing for a file nobody asked for', async () => {
    const studio = openApp();
    await land(studio);
    await mounted?.queryClient.invalidateQueries();
    expect(studio.sets).toEqual([]);
  });
});
