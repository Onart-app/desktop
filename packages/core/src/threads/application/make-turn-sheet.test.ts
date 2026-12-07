import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeMemoryFrames,
  makeMemoryProjects,
  makeMemoryTurns,
  makeMemoryWorkspaces,
} from '../../testing/index.ts';
import { makeTurnSheet } from './make-turn-sheet.ts';

import type { ContactSheets, SheetRequest } from '../../frames/index.ts';
import type { Frame, Turn, TurnId } from '@onart/contracts';

const TURN: TurnId = 'trn_aaaaaaaaaa';

const turn = { kind: 'generate', id: TURN } as unknown as Turn;
const frame = (n: number, over: Partial<Frame> = {}): Frame =>
  ({
    id: `frm_000000000${String(n)}`,
    turnId: TURN,
    status: 'active',
    width: 1376,
    height: 768,
    files: {
      image: { win: `E:\\out\\f${String(n)}.png`, wsl: `/mnt/e/out/f${String(n)}.png` },
      sidecar: { win: `E:\\out\\f${String(n)}.json`, wsl: `/mnt/e/out/f${String(n)}.json` },
    },
    ...over,
  }) as unknown as Frame;

/** No project of these turns belongs to the anonymous session. */
const PLAIN = { projects: makeMemoryProjects(), workspaces: makeMemoryWorkspaces() };

/** A recorder in place of sharp: what it was asked to compose; the PNG it answers is fixed. */
const PNG = 'iVBORw=='; // base64 of a PNG's first bytes: the use case passes it on
const recorder = () => {
  const composed: SheetRequest[] = [];
  const sheets: ContactSheets = {
    compose: (request) => {
      composed.push(request);
      return Promise.resolve({ png: PNG, width: 1376, height: 2328 });
    },
  };
  return { composed, sheets };
};

describe('makeTurnSheet', () => {
  it('composes the active frames in request order and answers the PNG, its size and the count', async () => {
    const turns = makeMemoryTurns();
    turns.insert(turn);
    const frames = makeMemoryFrames();
    for (const n of [1, 2, 3]) {
      frames.insert(frame(n));
    }
    frames.insert(frame(4, { status: 'trashed' }));
    const { composed, sheets } = recorder();

    const answer = await makeTurnSheet({ turns, frames, ...PLAIN, sheets })({
      id: TURN,
    });

    expect(answer).toEqual({
      png: PNG,
      width: 1376,
      height: 2328,
      frames: 3,
    });
    expect(composed).toHaveLength(1);
    expect(composed[0]?.sources).toEqual(['E:\\out\\f1.png', 'E:\\out\\f2.png', 'E:\\out\\f3.png']);
    expect(composed[0]?.grid).toMatchObject({ columns: 1, rows: 3 });
  });

  it('answers NOT_FOUND for an unknown turn and for a turn with no active frame', async () => {
    const turns = makeMemoryTurns();
    turns.insert(turn);
    const frames = makeMemoryFrames();
    frames.insert(frame(1, { status: 'trashed' }));
    const { composed, sheets } = recorder();
    const sheet = makeTurnSheet({ turns, frames, ...PLAIN, sheets });

    await expect(sheet({ id: 'trn_bbbbbbbbbb' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(sheet({ id: TURN })).rejects.toBeInstanceOf(AppError);
    expect(composed).toHaveLength(0);
  });
});

describe('makeTurnSheet over a list of frames', () => {
  const setupList = () => {
    const turns = makeMemoryTurns();
    const frames = makeMemoryFrames();
    for (const n of [1, 2, 3]) {
      frames.insert(frame(n));
    }
    frames.insert(frame(4, { status: 'trashed' }));
    const { composed, sheets } = recorder();
    const sheet = makeTurnSheet({ turns, frames, ...PLAIN, sheets });
    return { sheet, composed };
  };

  it('composes the chosen frames in the order given, once each', async () => {
    const { sheet, composed } = setupList();

    const answer = await sheet({
      frameIds: ['frm_0000000003', 'frm_0000000001', 'frm_0000000003'],
    });

    expect(composed[0]?.sources).toEqual(['E:\\out\\f3.png', 'E:\\out\\f1.png']);
    expect(answer.frames).toBe(2);
  });

  it('refuses an unknown frame and a trashed one, composing nothing', async () => {
    const { sheet, composed } = setupList();

    await expect(sheet({ frameIds: ['frm_0000000001', 'frm_0000000009'] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(sheet({ frameIds: ['frm_0000000004'] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(composed).toHaveLength(0);
  });
});
