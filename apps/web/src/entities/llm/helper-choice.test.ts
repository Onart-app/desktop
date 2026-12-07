import { afterEach, describe, expect, it, vi } from 'vitest';

import { useStudioApi } from '../../shared/api/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useHelperChoice } from './helper-choice.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { LlmSettingsPatch } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
});

describe('a commit of the «Асистент» settings', () => {
  it('with a label is a row that puts the old value back; the key, sent with none, is no row', async () => {
    const stored = { temperature: 0.7 };
    const set = vi.fn((input: { llm: LlmSettingsPatch }) => {
      Object.assign(stored, input.llm);
      return Promise.resolve({});
    });
    const base = makeFakeStudio().client as unknown as { settings: Record<string, unknown> };
    const client = {
      ...base,
      settings: {
        ...base.settings,
        get: () => Promise.resolve({ llm: { ...stored } }),
        set,
      },
    } as unknown as StudioClient;
    const mounted = mountHooks(client, () => ({
      choice: useHelperChoice(),
      orpc: useStudioApi().orpc,
    }));
    opened.push(mounted);
    mounted.queryClient.setQueryData(mounted.api.orpc.settings.get.key({ type: 'query' }), {
      llm: { temperature: 0.7 },
    });

    expect(await mounted.api.choice.commit({ apiKey: 'secret' })).toBeNull();
    const acts = useActStore();
    expect(acts.rows).toHaveLength(0);

    expect(await mounted.api.choice.commit({ temperature: 0.2 }, 'Temperature changed')).toBeNull();
    expect(acts.rows).toHaveLength(1);
    expect((await acts.flipLatest('undo')).kind).toBe('done');
    expect(set).toHaveBeenLastCalledWith({ llm: { temperature: 0.7 } });
  });
});
