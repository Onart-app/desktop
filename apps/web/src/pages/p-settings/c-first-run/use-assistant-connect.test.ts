import { afterEach, describe, expect, it } from 'vitest';

import { mountHooks } from '../../../testing/hook-app.ts';
import { fakeLlmStudio } from '../../../testing/llm-studio.ts';
import { until } from '../../../testing/until.ts';
import { useAssistantConnect } from './use-assistant-connect.ts';

import type { StudioClient } from '../../../shared/api/index.ts';
import type { MountedHooks } from '../../../testing/hook-app.ts';
import type { LlmSettingsPatch } from '@onart/contracts';

let mounted: MountedHooks<ReturnType<typeof useAssistantConnect>> | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const ADDRESS = 'http://192.168.1.20:8080/v1';

/**
 * The add row mounted over a studio that answers `llm.connect` as the real one does: it asks the server, adds it to the list with the next
 * id and keeps what it was told in `patches`; `answers` says whether the server answers its models.
 */
function mountRow(own: boolean, answers = true) {
  const studio = fakeLlmStudio();
  const patches: LlmSettingsPatch[] = [];
  const servers: { id: string; address: string; host: string; keySet: boolean }[] = [];
  const client = studio.gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  studio.gallery.studio.client = {
    ...client,
    settings: {
      ...client.settings,
      set: ({ llm = {} }: { llm?: LlmSettingsPatch }) => {
        patches.push(llm);
        if (llm.connect !== undefined) {
          if (!answers) {
            return Promise.reject(new Error('the server does not answer'));
          }
          servers.push({
            id: `llm-${String(servers.length + 1)}`,
            address: llm.connect.address,
            host: '192.168.1.20',
            keySet: llm.connect.key !== undefined,
          });
        }
        return Promise.resolve({
          ...structuredClone(studio.settings),
          llm: { ...structuredClone(studio.settings.llm), servers: structuredClone(servers) },
        });
      },
    },
  } as unknown as StudioClient;
  mounted = mountHooks(studio.gallery.studio.client, () => useAssistantConnect(() => own));
  return patches;
}

describe('the first run connects the assistant’s server', () => {
  it('adds it to the list and makes it the one in use, the assistant’s source with it while no assistant of the studio’s own is here', async () => {
    const patches = mountRow(false);
    if (mounted === undefined) {
      throw new Error('not mounted');
    }
    mounted.api.url.value = ADDRESS;
    mounted.api.key.value = 'secret';
    await mounted.api.connect();
    expect(patches[0]).toEqual({ connect: { address: ADDRESS, key: 'secret' } });
    expect(patches[1]).toEqual({ active: 'llm-1', source: 'external' });
    expect(mounted.api.line.value.kind).toBe('ok');
  });

  it('leaves the source with an assistant of the studio’s own that is installed or on its way', async () => {
    const patches = mountRow(true);
    if (mounted === undefined) {
      throw new Error('not mounted');
    }
    mounted.api.url.value = ADDRESS;
    await mounted.api.connect();
    await until(() => {
      expect(patches).toHaveLength(2);
    });
    expect(patches[0]).toEqual({ connect: { address: ADDRESS } });
    expect(patches[1]).toEqual({ active: 'llm-1' });
  });

  it('says a server that does not answer is not connected, keeps what was typed and stores nothing more', async () => {
    const patches = mountRow(false, false);
    if (mounted === undefined) {
      throw new Error('not mounted');
    }
    mounted.api.url.value = ADDRESS;
    await mounted.api.connect();
    expect(mounted.api.line.value.kind).toBe('off');
    expect(mounted.api.url.value).toBe(ADDRESS);
    expect(patches).toHaveLength(1);
  });
});
