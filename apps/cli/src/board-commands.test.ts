import { layoutBoard } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  gen,
  genShort,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, PROJECT, WORKSPACE } from './testing/fixtures.ts';

import type { Board } from '@onart/contracts';

afterEach(stopFakeStudio);

const OTHER = 'prj_9876543210';
const OTHER_FRAME = 'frm_9876543210';
const NOTE = 'nte_0123456789';

const BOARD: Board = {
  workspaceId: WORKSPACE.id,
  sections: [
    {
      projectId: PROJECT.id,
      name: 'People',
      frames: [
        { id: FRAME.id, w: 512, h: 640, vote: 'like', favorite: true },
        { id: 'frm_0000000002', w: 640, h: 512, at: { x: 700, y: 60, seq: 1 } },
      ],
    },
    { projectId: OTHER, name: 'Places', frames: [{ id: OTHER_FRAME, w: 512, h: 512 }] },
  ],
  notes: [
    {
      id: NOTE,
      x: 30,
      y: 40,
      text: 'a long thought about the second section that goes past sixty characters easily',
      author: 'user',
      createdAt: '2026-11-14T10:00:00.000Z',
      updatedAt: '2026-11-14T10:00:00.000Z',
    },
  ],
};

const laid = layoutBoard(BOARD);
const anchorOf = (projectId: string) =>
  laid.sections.find((one) => one.projectId === projectId)?.at;

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/board/get': () => BOARD,
      '/rpc/board/place': () => ({
        workspaceId: WORKSPACE.id,
        items: [{ kind: 'frame', id: FRAME.id, was: null, projectId: PROJECT.id }],
      }),
      '/rpc/board/unplace': () => ({
        workspaceId: WORKSPACE.id,
        sections: [],
        frames: [{ id: FRAME.id, projectId: PROJECT.id, x: 1, y: 2 }],
      }),
      '/rpc/board/note/add': () => ({ ...BOARD.notes[0], id: 'nte_9999999999' }),
      '/rpc/board/note/edit': () => BOARD.notes[0],
      '/rpc/board/note/delete': () => BOARD.notes[0],
      '/rpc/ui/command': () => ({ done: true }),
    }),
  );

const failure = (code: string) => ({ error: { code } });

describe('onart board', () => {
  it('answers the sections and notes in a few hundred bytes, and one section’s frames with their boxes', async () => {
    const url = await studio();
    const short = await genShort(['board'], { ONART_URL: url });
    expect(JSON.stringify(short.json).length).toBeLessThan(600);
    expect(short.json).toMatchObject({
      workspace: WORKSPACE.name,
      sections: [
        { name: 'People', frames: 2, moved: 1 },
        { name: 'Places', frames: 1 },
      ],
      notes: [{ id: NOTE }],
    });
    expect(String((short.json.notes as { text: string }[])[0]?.text).length).toBeLessThanOrEqual(
      60,
    );

    const section = await gen(['board', '--section', 'people'], { ONART_URL: url });
    const frames = section.json.frames as {
      id: string;
      box: string;
      vote?: string;
      star?: boolean;
    }[];
    expect(frames.map((one) => one.id)).toEqual([FRAME.id, 'frm_0000000002']);
    expect(frames[0]).toMatchObject({ vote: 'like', star: true });
    const moved = laid.frames.find((one) => one.id === 'frm_0000000002')?.box;
    expect(frames[1]?.box).toBe(
      [moved?.x, moved?.y, moved?.w, moved?.h].map((one) => String(Math.round(one ?? 0))).join(','),
    );
  });

  it('puts a frame dropped in another section into it, relative to that section, and puts sections and notes', async () => {
    const url = await studio();
    const other = anchorOf(OTHER);
    const dropAt = `${String((other?.x ?? 0) + 15)},${String((other?.y ?? 0) + 25)}`;
    const dropped = await gen(['board', 'place', FRAME.id, '--at', dropAt, '--section', 'Places'], {
      ONART_URL: url,
    });
    expect(dropped.exitCode).toBe(0);
    expect(dropped.json).toMatchObject({ placed: FRAME.id, moved: true });
    await gen(['board', 'place', OTHER_FRAME, '--at', '40,50'], { ONART_URL: url });
    await gen(['board', 'place', 'Places', '--at', '3000,100'], { ONART_URL: url });
    await gen(['board', 'place', NOTE, '--at', '60,70'], { ONART_URL: url });
    expect(inputsOf('/rpc/board/place')).toEqual([
      { items: [{ kind: 'frame', id: FRAME.id, x: 15, y: 25, projectId: OTHER }] },
      {
        items: [
          { kind: 'frame', id: OTHER_FRAME, x: 40 - (other?.x ?? 0), y: 50 - (other?.y ?? 0) },
        ],
      },
      { items: [{ kind: 'section', id: OTHER, x: 3000, y: 100 }] },
      { items: [{ kind: 'note', id: NOTE, x: 60, y: 70 }] },
    ]);
  });

  it('writes notes on the board or in a section, edits and deletes them, and resets only on the user’s word', async () => {
    const url = await studio();
    const first = anchorOf(PROJECT.id);
    await gen(['board', 'note', 'add', 'idea', '--at', '5,6'], { ONART_URL: url });
    await gen(
      [
        'board',
        'note',
        'add',
        'sketch',
        '--at',
        '100,200',
        '--section',
        'People',
        '--width',
        '300',
      ],
      { ONART_URL: url },
    );
    expect(inputsOf('/rpc/board/note/add')).toEqual([
      { workspaceId: WORKSPACE.id, text: 'idea', x: 5, y: 6 },
      {
        workspaceId: WORKSPACE.id,
        text: 'sketch',
        x: 100 - (first?.x ?? 0),
        y: 200 - (first?.y ?? 0),
        width: 300,
        projectId: PROJECT.id,
      },
    ]);
    await gen(['board', 'note', 'edit', NOTE, 'new text'], { ONART_URL: url });
    await gen(['board', 'note', 'rm', NOTE], { ONART_URL: url });
    expect(inputsOf('/rpc/board/note/edit')).toEqual([{ id: NOTE, text: 'new text' }]);
    expect(inputsOf('/rpc/board/note/delete')).toEqual([{ id: NOTE }]);

    const refused = await gen(['board', 'reset', '--section', 'People'], { ONART_URL: url });
    expect(refused.json).toMatchObject(failure('CONFIRM_NEEDED'));
    expect(inputsOf('/rpc/board/unplace')).toEqual([]);
    const done = await gen(['board', 'reset', '--section', 'People', '--yes'], { ONART_URL: url });
    expect(done.json).toMatchObject({ reset: { frames: 1 }, section: 'People' });
    expect(inputsOf('/rpc/board/unplace')).toEqual([
      { workspaceId: WORKSPACE.id, projectId: PROJECT.id },
    ]);
  });

  it('refuses a bad place, an unknown section or note and a section given for a section before changing anything', async () => {
    const url = await studio();
    const run = async (argv: string[]) => (await gen(argv, { ONART_URL: url })).json;
    expect(await run(['board', 'place', FRAME.id, '--at', '12'])).toMatchObject(
      failure('INVALID_INPUT'),
    );
    expect(
      await run(['board', 'note', 'add', 'x', '--at', '1,2', '--section', 'Missing']),
    ).toMatchObject(failure('NOT_FOUND'));
    expect(await run(['board', 'place', 'nte_0000000000', '--at', '1,2'])).toMatchObject(
      failure('NOT_FOUND'),
    );
    expect(
      await run(['board', 'place', 'Places', '--at', '1,2', '--section', 'People']),
    ).toMatchObject(failure('INVALID_INPUT'));
    expect(inputsOf('/rpc/board/place')).toEqual([]);
    expect(inputsOf('/rpc/board/note/add')).toEqual([]);
  });

  it('opens the board in the window, centred on a frame or on a section by name', async () => {
    const url = await studio();
    await gen(['window', 'show', '--board'], { ONART_URL: url });
    await gen(['window', 'show', '--board', '--at', 'Places'], { ONART_URL: url });
    await gen(['window', 'show', '--board', '--at', FRAME.id], { ONART_URL: url });
    expect(inputsOf('/rpc/ui/command')).toEqual([
      { command: { kind: 'show', show: { board: {} } } },
      { command: { kind: 'show', show: { board: { at: OTHER } } } },
      { command: { kind: 'show', show: { board: { at: FRAME.id } } } },
    ]);
    expect(
      (await gen(['window', 'show', '--at', FRAME.id], { ONART_URL: url })).json,
    ).toMatchObject(failure('INVALID_INPUT'));
  });
});
