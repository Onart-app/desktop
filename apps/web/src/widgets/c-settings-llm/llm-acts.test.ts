import { afterEach, describe, expect, it, vi } from 'vitest';

import { useStudioApi } from '../../shared/api/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useLlmActions } from './use-llm-actions.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { LlmInstalled, LlmSettingsPatch } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
});

const EFFECTIVE = {
  context: 8192,
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  minP: 0.05,
  presencePenalty: 0,
} as const;

describe("a model's own values enter the history", () => {
  it('swap with what the model had, also a value the user never changed', async () => {
    const effective: Record<string, unknown> = { ...EFFECTIVE };
    const set = vi.fn((input: { llm: LlmSettingsPatch }) => {
      Object.assign(effective, input.llm.local?.models?.gemma);
      return Promise.resolve({});
    });
    const base = makeFakeStudio().client as unknown as {
      llm: Record<string, unknown>;
      settings: Record<string, unknown>;
    };
    const client = {
      ...base,
      llm: {
        ...base.llm,
        installed: () =>
          Promise.resolve({
            models: [{ id: 'gemma', name: 'Gemma', effective: { ...effective } }],
          }),
      },
      settings: { ...base.settings, set },
    } as unknown as StudioClient;
    const commit = async (patch: LlmSettingsPatch): Promise<null> => {
      await set({ llm: patch });
      return null;
    };
    const mounted = mountHooks(client, () => ({
      actions: useLlmActions(commit),
      orpc: useStudioApi().orpc,
    }));
    opened.push(mounted);
    mounted.queryClient.setQueryData(mounted.api.orpc.llm.installed.key({ type: 'query' }), {
      models: [{ id: 'gemma', name: 'Gemma', effective: { ...EFFECTIVE } } as LlmInstalled],
    });

    expect(await mounted.api.actions.setOverrides('gemma', { topK: 60 })).toBeNull();

    const acts = useActStore();
    expect((await acts.flipLatest('undo')).kind).toBe('done');
    expect(set).toHaveBeenLastCalledWith({ llm: { local: { models: { gemma: { topK: 40 } } } } });
    expect((await acts.flipLatest('redo')).kind).toBe('done');
    expect(set).toHaveBeenLastCalledWith({ llm: { local: { models: { gemma: { topK: 60 } } } } });
  });
});
