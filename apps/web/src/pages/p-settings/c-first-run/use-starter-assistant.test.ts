import { afterEach, describe, expect, it } from 'vitest';

import { demoLlmStudio } from '../../../testing/llm-studio.ts';
import { mountHooks } from '../../../testing/hook-app.ts';
import { llmFile, llmRepo, QWEN_REPO } from '../../../testing/llm-catalog.ts';
import { until } from '../../../testing/until.ts';
import { useStarterAssistant } from './use-starter-assistant.ts';

import type { MountedHooks } from '../../../testing/hook-app.ts';
import type { LlmStudio } from '../../../testing/llm-studio.ts';

const QUANT = 'Qwen3.5-4B-GGUF-Q6_K.gguf';
let mounted: MountedHooks<ReturnType<typeof useStarterAssistant>> | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** A studio that runs its own models, whose shortlist holds the Qwen repo, and the window's assistant mounted over it. */
async function openWindow(active?: string): Promise<LlmStudio> {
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
  mounted = mountHooks(studio.gallery.studio.client, () => useStarterAssistant());
  await until(() => {
    expect(mounted?.api.row.value).not.toBeNull();
  });
  return studio;
}

/** The file arrives and the studio's lists are read again, as the events of the app do. */
async function land(studio: LlmStudio): Promise<void> {
  studio.finish(QWEN_REPO, QUANT);
  await mounted?.queryClient.invalidateQueries();
}

describe('the first run offers the assistant', () => {
  it('asks the studio for the recommended quant only on a press, and stops it on the press of «Зупинити»', async () => {
    const studio = await openWindow();
    expect(studio.downloads, 'opening the window downloads nothing').toEqual([]);
    await mounted?.api.download();
    expect(studio.downloads).toEqual([{ repo: QWEN_REPO, path: QUANT }]);
    await mounted?.api.cancel();
    expect(studio.cancels).toEqual([{ repo: QWEN_REPO, path: QUANT }]);
  });

  it('chooses it when its download lands and no assistant is chosen, and loads nothing', async () => {
    const studio = await openWindow();
    await mounted?.api.download();
    await land(studio);
    await until(() => {
      expect(studio.sets).toHaveLength(1);
    });
    expect(studio.sets[0]?.source).toBe('studio');
    expect(studio.sets[0]?.local?.active).toMatch(new RegExp(`${QUANT}$`));
    expect(studio.restarts).toBe(0);
  });

  it('leaves the choice alone when another assistant is already chosen', async () => {
    const studio = await openWindow('mine.gguf');
    await mounted?.api.download();
    await land(studio);
    await until(() => {
      expect(mounted?.api.row.value?.state.action).toBe('installed');
    });
    expect(studio.sets).toEqual([]);
  });
});
