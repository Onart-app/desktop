/**
 * `draft.get | set` over a studio on port 0 with its own data dir: the panel's draft of a workspace is kept by the studio, so
 * another client finds it, and the anonymous session keeps none. The user is the `web` client, the agent `cli`.
 */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

/** What the studio left in `studio_meta` under the draft keys (read once the studio is stopped, so its WAL is in the file). */
const draftRows = (): Record<string, string> => {
  const db = new DatabaseSync(join(world.dataDir, 'studio.db'), { readOnly: true });
  try {
    const rows = db.prepare("SELECT key, value FROM studio_meta WHERE key LIKE 'draft.%'").all();
    return Object.fromEntries(rows.map((row) => [String(row.key), String(row.value)]));
  } finally {
    db.close();
  }
};

describe('draft', () => {
  it('is kept per workspace for any client: a write is found by another device, a patch keeps the rest', async () => {
    const { studio, client } = await world.start();
    const second = clientFor(studio.url, { [CLIENT_HEADER]: 'web' });
    const { id: workspaceId } = (await client.workspaces.list())[0] ?? { id: null };
    if (workspaceId === null) {
      throw new Error('the studio has no workspace');
    }
    const other = await client.workspaces.add({ name: 'Особистий' });

    expect(await client.draft.get({ workspaceId })).toBeNull();
    await client.draft.set({ workspaceId, draft: { prompt: 'a lighthouse', negative: 'blur' } });
    await second.draft.set({ workspaceId, draft: { prompt: 'a lighthouse at dusk' } });

    expect(await client.draft.get({ workspaceId })).toEqual({
      prompt: 'a lighthouse at dusk',
      negative: 'blur',
    });
    expect(await client.draft.get({ workspaceId: other.id })).toBeNull();
  });

  it('keeps nothing for the anonymous session: its write is refused, an agent cannot name it, and no row is made', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const session = await client.anonymous.start();

    expect(
      await refusalOf(
        client.draft.set({ workspaceId: session.workspaceId, draft: { prompt: 'x' } }),
      ),
    ).toMatchObject({ code: 'CONFLICT', data: { reason: 'anonymous' } });
    expect(await refusalOf(client.draft.get({ workspaceId: session.workspaceId }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'anonymous' },
    });
    expect(await refusalOf(agent.draft.get({ workspaceId: session.workspaceId }))).toMatchObject({
      code: 'NOT_FOUND',
    });

    await client.anonymous.end({ discard: true });
    await world.stopAll();
    expect(draftRows()).toEqual({});
  });

  it('removes the draft row of a workspace that is deleted', async () => {
    const { client } = await world.start();
    const made = await client.workspaces.add({ name: 'Тимчасовий' });
    await client.draft.set({ workspaceId: made.id, draft: { prompt: 'private words' } });

    await client.workspaces.delete({ id: made.id });
    await world.stopAll();

    expect(draftRows()).toEqual({});
  });
});
