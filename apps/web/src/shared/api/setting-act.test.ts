import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../ui/index.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { createStudioQueries } from './client.ts';
import { useActStore } from '../lib/index.ts';
import { useSettingActs } from './setting-act.ts';

import type { MountedHooks } from '../../testing/hook-app.ts';
import type { AbsentValue } from '../lib/index.ts';
import type { StudioClient } from './client.ts';
import type { SettingsSetInput } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

type Tree = Record<string, unknown>;

/** `patch` laid over `base` the way `settings.set` merges: a null removes the key. */
function merged(base: Tree, patch: Tree): Tree {
  const out: Tree = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      Reflect.deleteProperty(out, key);
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      out[key] = merged((out[key] ?? {}) as Tree, value as Tree);
    } else {
      out[key] = value;
    }
  }
  return out;
}

const START: Tree = {
  memory: { autoLoad: { diffusion: true }, idleToRamMinutes: 10, idleOutMinutes: 30 },
  paths: { gallery: 'D:\\gallery' },
  models: { params: { m1: { cfg: 4 } }, variants: {} },
  devices: { textEncoder: {} },
  agent: { maintenance: { enabled: false, message: '' } },
};

interface Case {
  name: string;
  patch: SettingsSetInput;
  /** What a leaf the settings do not hold is put back as. */
  absent?: AbsentValue;
  /** The patch the undo sends. */
  undo: SettingsSetInput;
}

/** One user's change per kind of key: the old value from the cache, an absent one as null (or the key's own empty word). */
const CASES: Case[] = [
  {
    name: 'an idle time',
    patch: { memory: { idleOutMinutes: 60 } },
    undo: { memory: { idleOutMinutes: 30 } },
  },
  {
    name: 'a folder never set',
    patch: { paths: { models: 'E:\\models' } },
    absent: '',
    undo: { paths: { models: '' } },
  },
  {
    name: 'a model parameter with no entry',
    patch: { models: { params: { m2: { cfg: 8 } } } },
    undo: { models: { params: { m2: { cfg: null } } } },
  },
  {
    name: 'a text encoder device with no entry',
    patch: { devices: { textEncoder: { m1: 'cpu' } } },
    absent: 'gpu',
    undo: { devices: { textEncoder: { m1: 'gpu' } } },
  },
  {
    name: 'the maintenance message',
    patch: { agent: { maintenance: { message: 'Back at 18:00' } } },
    undo: { agent: { maintenance: { message: '' } } },
  },
];

describe('a settings change enters the history with the old value from the cache', () => {
  it.each(CASES)('$name', async ({ patch, absent, undo }) => {
    let current = START;
    const set = vi.fn((input: Tree) => {
      current = merged(current, input);
      return Promise.resolve(current);
    });
    const client = {
      settings: { get: () => Promise.resolve(current), set },
    } as unknown as StudioClient;
    const mounted = mountHooks(client, () => useSettingActs());
    opened.push(mounted);
    mounted.queryClient.setQueryData(
      createStudioQueries(client).settings.get.key({ type: 'query' }),
      START,
    );

    await mounted.api.act(patch, 'Change', absent === undefined ? {} : { absent });
    const store = useActStore();
    const row = store.rows.at(-1);
    expect(row?.label).toBe('Change');

    expect((await store.flipLatest('undo')).kind).toBe('done');
    expect(set).toHaveBeenLastCalledWith(undo);
    expect((await store.flipLatest('redo')).kind).toBe('done');
    expect(set).toHaveBeenLastCalledWith(patch);
  });

  it('records nothing for a change that puts the same value, or one the studio refuses', async () => {
    const client = {
      settings: {
        get: () => Promise.resolve(START),
        set: vi.fn((input: Tree) =>
          'paths' in input ? Promise.reject(new Error('refused')) : Promise.resolve(START),
        ),
      },
    } as unknown as StudioClient;
    const mounted = mountHooks(client, () => useSettingActs());
    opened.push(mounted);
    mounted.queryClient.setQueryData(
      createStudioQueries(client).settings.get.key({ type: 'query' }),
      START,
    );
    await mounted.api.act({ memory: { idleOutMinutes: 30 } }, 'Same');
    await expect(mounted.api.act({ paths: { gallery: 'X:\\' } }, 'Refused')).rejects.toThrow();
    expect(useActStore().rows).toHaveLength(0);
  });
});
