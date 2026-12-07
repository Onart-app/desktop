import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeMemoryWorkspaces } from '../../testing/index.ts';
import { SESSION_WORKSPACE } from '../../testing/move-world.ts';
import { makeFakeAdapter } from '../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeForgetDraft, makeGetDraft, makeSetDraft } from './draft.ts';

import type { DraftPatch, FrameId, WorkspaceId } from '@onart/contracts';

const frame = (digit: string): FrameId => `frm_${digit.repeat(10)}`;
const STORED_KEY = `draft.${MAIN_WORKSPACE_ID}`;

const world = () => {
  const rows = new Map<string, string>();
  const meta = {
    read: (key: string) => rows.get(key),
    write: (key: string, value: string) => {
      rows.set(key, value);
    },
    remove: (key: string) => {
      rows.delete(key);
    },
  };
  const workspaces = makeMemoryWorkspaces([SESSION_WORKSPACE]);
  // the fake model's edit takes at most two references
  const adapters = makeAdapterRegistry([makeFakeAdapter()]);
  const deps = { meta, workspaces, adapters };
  return {
    rows,
    workspaces,
    get: makeGetDraft(deps),
    set: makeSetDraft(deps),
    forget: makeForgetDraft(deps),
  };
};

const put = (draft: DraftPatch, workspaceId: WorkspaceId = MAIN_WORKSPACE_ID) => ({
  workspaceId,
  draft,
});

describe('the painted area in a stored draft', () => {
  const mask = { id: 'ast_000000000d', width: 1024, height: 1536 } as const;

  it('reads a draft stored before the area existed, as the panel starts from it', async () => {
    const { rows, get } = world();
    rows.set(STORED_KEY, JSON.stringify({ prompt: 'old', refs: [frame('a')], base: true }));
    const read = await get({ workspaceId: MAIN_WORKSPACE_ID });
    expect(read).toEqual({ prompt: 'old', refs: [frame('a')], base: true });
    expect(read).not.toHaveProperty('mask');
  });

  it('keeps an area through a write and a read, and a later write that does not name it leaves it', async () => {
    const { get, set } = world();
    await set(put({ refs: [frame('a')], base: true, mask }));
    await set(put({ prompt: 'a red hat' }));
    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toEqual({
      refs: [frame('a')],
      base: true,
      mask,
      prompt: 'a red hat',
    });
    await set(put({ mask: null }));
    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toMatchObject({ mask: null });
  });
});

describe('the draft of a workspace', () => {
  it('reads as none until written, then as written; a second write replaces the fields it gives and keeps the rest', async () => {
    const { get, set } = world();
    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toBeNull();

    await set(put({ prompt: 'a lighthouse', negative: 'blur', count: 2 }));
    await set(put({ prompt: 'a lighthouse at dusk' }));

    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toEqual({
      prompt: 'a lighthouse at dusk',
      negative: 'blur',
      count: 2,
    });
  });

  it('cuts the references at the largest refs.max of any model and answers the draft as stored', async () => {
    const { get, set } = world();
    const answer = await set(put({ refs: [frame('a'), frame('b'), frame('c')], base: true }));

    expect(answer.refs).toEqual([frame('a'), frame('b')]);
    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toEqual(answer);
  });

  it('keeps nothing for the anonymous session: a write and a read are refused and no row is made', async () => {
    const { rows, get, set } = world();
    const refusal = { code: 'CONFLICT', details: { reason: 'anonymous' } };

    await expect(set(put({ prompt: 'secret' }, SESSION_WORKSPACE.id))).rejects.toMatchObject(
      refusal,
    );
    await expect(get({ workspaceId: SESSION_WORKSPACE.id })).rejects.toMatchObject(refusal);
    expect(rows.size).toBe(0);
  });

  it('refuses a workspace that does not exist', async () => {
    const { set } = world();
    await expect(set(put({ prompt: 'x' }, 'wsp_0000000001'))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('reads a damaged text as none, and the next write replaces it', async () => {
    const { rows, get, set } = world();
    rows.set(STORED_KEY, '{"prompt": ');
    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toBeNull();

    await set(put({ prompt: 'fresh' }));
    expect(await get({ workspaceId: MAIN_WORKSPACE_ID })).toEqual({ prompt: 'fresh' });
  });

  it('removes the row of a workspace that is gone and makes no row for one that never had a draft', async () => {
    const { rows, workspaces, set, forget } = world();
    await set(put({ prompt: 'mine' }));
    workspaces.remove(MAIN_WORKSPACE_ID);

    forget(MAIN_WORKSPACE_ID);
    forget(SESSION_WORKSPACE.id);

    expect(rows.size).toBe(0);
  });

  it('forgets nothing while the workspace exists', async () => {
    const { rows, set, forget } = world();
    await set(put({ prompt: 'mine' }));

    forget(MAIN_WORKSPACE_ID);

    expect(rows.get(STORED_KEY)).toContain('mine');
  });
});
