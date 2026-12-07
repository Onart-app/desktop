import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeAnonymousScope } from './anonymous-scope.ts';

import type { LlmTask, ModelMemory, StudioEvent } from '@onart/contracts';
import type { Stores } from './stores.ts';

const DATA = 'E:\\Studio\\data';
const SESSION_PROJECT = 'prj_s3ss10n000';
const NORMAL_PROJECT = 'prj_n0rma1aaaa';

/** The scope over two projects: the session's and a normal one's. */
const scope = () => {
  const stores = {
    workspaces: {
      list: () => [
        { id: 'wsp_sessionaaa', kind: 'anonymous' },
        { id: 'wsp_normalaaaa', kind: 'normal' },
      ],
    },
    jobs: { list: () => [] },
    projects: {
      findById: (id: string) =>
        id === SESSION_PROJECT
          ? { id, workspaceId: 'wsp_sessionaaa' }
          : id === NORMAL_PROJECT
            ? { id, workspaceId: 'wsp_normalaaaa' }
            : undefined,
    },
  } as unknown as Stores;
  return makeAnonymousScope(stores, DATA);
};

const task = (id: string, projectId?: string): LlmTask => ({ id, projectId }) as LlmTask;

/** A memory whose one part is held by the helper call `taskId`. */
const heldBy = (taskId: string): ModelMemory =>
  ({
    parts: [
      {
        key: 'k:1',
        name: 'M',
        models: [],
        use: { kind: 'llm', taskId, doing: 'write' },
        neededBy: 0,
      },
    ],
    transitions: [],
    gpu: null,
    ram: null,
  }) as unknown as ModelMemory;

const changed = (memory: ModelMemory): StudioEvent =>
  ({ type: 'memory.changed', data: { change: null, status: memory } }) as unknown as StudioEvent;

describe('a memory part held by a helper call', () => {
  it('shows an agent only the calls of a normal project, and nothing while the lane is unbound or the call is gone', () => {
    const one = scope();
    const agent = one.viewFor('normal', true);
    expect(agent.memory(heldBy('llm_normalaaaa')).parts[0]?.use).toBeNull();

    one.bindLane(() => [
      task('llm_sessionaaa', SESSION_PROJECT),
      task('llm_normalaaaa', NORMAL_PROJECT),
      task('llm_loadaaaaaa'),
    ]);
    expect(agent.memory(heldBy('llm_sessionaaa')).parts[0]?.use).toBeNull();
    expect(agent.memory(heldBy('llm_normalaaaa')).parts[0]?.use).toMatchObject({
      taskId: 'llm_normalaaaa',
    });
    expect(agent.memory(heldBy('llm_loadaaaaaa')).parts[0]?.use).not.toBeNull();
    expect(agent.memory(heldBy('llm_goneaaaaaa')).parts[0]?.use).toBeNull();
    // the user's window on the session side reads the call of its own side in full, the other's as `other`
    const window = one.viewFor('session');
    expect(window.memory(heldBy('llm_sessionaaa')).parts[0]?.use).toMatchObject({ kind: 'llm' });
    expect(window.memory(heldBy('llm_normalaaaa')).parts[0]?.use).toEqual({ kind: 'other' });
    expect(window.event(changed(heldBy('llm_normalaaaa')))?.type).toBe('memory.changed');
  });
});

describe('a path inside the session folder', () => {
  it('is hidden, whatever its spelling; a path elsewhere in the data folder is not', () => {
    const one = scope();
    expect(one.hidden(join(DATA, 'anonymous', 'wsp_sessionaaa', 'a.png'))).toBe(true);
    expect(one.hidden('e:/studio/DATA/anonymous/x.png')).toBe(true);
    expect(one.hidden(`${DATA}\\projects\\..\\anonymous\\x.png`)).toBe(true);
    expect(one.hidden(join(DATA, 'projects', 'real', 'a.png'))).toBe(false);
    expect(one.hidden(`${DATA}\\anonymousfox\\a.png`)).toBe(false);
    expect(one.hidden('anonymous\\a.png')).toBe(false);
  });
});
