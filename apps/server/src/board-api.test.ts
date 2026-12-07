/**
 * `board.*` over a studio on port 0 with its own data dir and the stub engine: the board of a workspace holds its projects as sections,
 * a frame dropped on another section moves into that project (its files move too), a note is stamped with who wrote it, and a project's
 * deletion for good frees its notes onto the board. The user is the `web` client, the agent `cli`.
 */
import { join } from 'node:path';

import { CLIENT_HEADER, layoutBoard } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

describe('board', () => {
  it('lists sections with compact frames, moves a frame dropped on another section and announces each change', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const one = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const two = await client.projects.add({ slug: 'two', outputRoot: join(world.base, 'two') });
    const [a] = await generate(client, one, [1]);
    const [b] = await generate(client, two, [2]);
    if (a === undefined || b === undefined) {
      throw new Error('the stub made no frames');
    }
    const seen = studio.events.bounds()?.newest ?? 0;

    const before = await client.board.get({ workspaceId: one.workspaceId });
    const sectionOf = (board: typeof before, id: string) =>
      board.sections.find((section) => section.projectId === id);
    expect(sectionOf(before, one.id)?.frames.map((frame) => frame.id)).toEqual([a.id]);
    expect(sectionOf(before, two.id)?.frames.map((frame) => frame.id)).toEqual([b.id]);

    // the user drops a frame on the other section: it moves there and stands where it was put
    const placed = await client.board.place({
      items: [{ kind: 'frame', id: a.id, x: 40, y: 50, projectId: two.id }],
    });
    expect(placed.items).toEqual([{ kind: 'frame', id: a.id, was: null, projectId: one.id }]);
    expect((await client.frames.get({ id: a.id })).projectId).toBe(two.id);
    const after = await client.board.get({ workspaceId: one.workspaceId });
    expect(sectionOf(after, one.id)?.frames).toEqual([]);
    expect(sectionOf(after, two.id)?.frames.find((frame) => frame.id === a.id)?.at).toMatchObject({
      x: 40,
      y: 50,
    });
    expect(studio.events.readAfter(seen).some((event) => event.type === 'board.changed')).toBe(
      true,
    );

    // an agent writes a note under its own name, and moving things is its call too; a reset of many places keeps the user's word
    const note = await agent.board.note.add({
      workspaceId: one.workspaceId,
      text: 'idea',
      x: 5,
      y: 6,
    });
    expect(note.author).toBe('agent:cli');
    await agent.board.place({ items: [{ kind: 'section', id: two.id, x: 900, y: 0 }] });
    expect(await refusalOf(agent.board.unplace({ workspaceId: one.workspaceId }))).toMatchObject({
      code: 'CONFIRM_NEEDED',
    });
    const dropped = await client.board.unplace({ workspaceId: one.workspaceId, projectId: two.id });
    expect(dropped).toMatchObject({
      sections: [{ projectId: two.id, x: 900, y: 0 }],
      frames: [{ id: a.id, projectId: two.id, x: 40, y: 50 }],
    });
    expect((await client.board.note.delete({ id: note.id })).text).toBe('idea');
  });

  it('frees the notes of a project deleted for good onto the board, where they stood', async () => {
    const { client } = await world.start();
    const doomed = await client.projects.add({
      slug: 'doomed',
      outputRoot: join(world.base, 'doomed'),
    });
    await generate(client, doomed, [1]);
    const note = await client.board.note.add({
      workspaceId: doomed.workspaceId,
      text: 'keep me',
      x: 12,
      y: 34,
      projectId: doomed.id,
    });
    const board = await client.board.get({ workspaceId: doomed.workspaceId });
    const standing = layoutBoard(board).notes.find((one) => one.id === note.id)?.box;

    await client.projects.delete({ id: doomed.id, purge: true });
    const left = (await client.board.get({ workspaceId: doomed.workspaceId })).notes;
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: note.id, text: 'keep me', x: standing?.x, y: standing?.y });
    expect(left[0]?.projectId).toBeUndefined();
  });
});
