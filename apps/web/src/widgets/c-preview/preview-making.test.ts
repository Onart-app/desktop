import { CardIdSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeFrame, fakeId, fakeJob } from '../../testing/fake-gallery.ts';
import { batchCells, historyView } from './preview-history.ts';
import { landedMain, makingView } from './preview-making.ts';

const CARD = CardIdSchema.parse(fakeId('crd', 7));
const settled = { profile: 'standard', width: 512, height: 768, steps: 25, cfg: 4, loras: [] };

/** The seeds of a request of four with no frame yet: the first draws, the other three wait. */
function request() {
  const own = { cardId: CARD, batch: true as const, settled };
  return [
    fakeJob({
      ...own,
      state: 'running',
      progress: { phase: 'running', step: 10, steps: 25, preview: 3 },
    }),
    fakeJob({ ...own }),
    fakeJob({ ...own }),
    fakeJob({ ...own }),
  ];
}

describe('a card in the making', () => {
  it('shows the live preview of the seed that draws, at the size its frame will have', () => {
    const [drawing, ...waiting] = request();
    const view = makingView([...waiting, ...(drawing === undefined ? [] : [drawing])]);
    expect(view.previewUrl).toBe(`/jobs/${drawing?.id ?? ''}/preview?rev=3`);
    expect(view.size).toEqual({ width: 512, height: 768 });
  });

  it('has no preview while no seed draws', () => {
    expect(makingView(request().slice(1)).previewUrl).toBeNull();
  });

  it('draws the row of a card with no frame yet: the drawing seed with its share, then each waiting one with its place', () => {
    const view = historyView([], { openId: null, work: undefined, batch: request() });
    expect(view?.thumbs).toEqual([]);
    expect(view?.cells.map((cell) => [cell.kind, cell.place, cell.progress])).toEqual([
      ['drawing', '1/4', 10 / 25],
      ['waiting', '2/4', null],
      ['waiting', '3/4', null],
      ['waiting', '4/4', null],
    ]);
  });

  it('numbers the waiting seeds after the versions made', () => {
    const first = fakeFrame({ cardId: CARD, main: true });
    const second = fakeFrame({ cardId: CARD, main: false });
    const [, ...waiting] = request();
    expect(batchCells(2, waiting.slice(0, 2)).map((cell) => cell.place)).toEqual(['3/4', '4/4']);
    const view = historyView([first, second], {
      openId: first.id,
      work: undefined,
      batch: waiting.slice(0, 2),
    });
    expect(view?.thumbs).toHaveLength(2);
    expect(view?.cells.map((cell) => cell.place)).toEqual(['3/4', '4/4']);
  });

  it('counts the places as the tile does: a failed seed took one, a cancelled one did not', () => {
    const [, ...waiting] = request();
    const cells = (turn: { total: number; done: number; failed: number; cancelled: number }) =>
      batchCells(0, waiting.slice(0, 2), turn).map((cell) => cell.place);
    expect(cells({ total: 4, done: 0, failed: 1, cancelled: 1 })).toEqual(['2/3', '3/3']);
    expect(cells({ total: 4, done: 1, failed: 1, cancelled: 0 })).toEqual(['3/4', '4/4']);
  });

  it('opens the frame once the card’s main lands, and not before', () => {
    const version = fakeFrame({ cardId: CARD, main: false });
    expect(landedMain([version], CARD)).toBeUndefined();
    const main = fakeFrame({ cardId: CARD, main: true });
    expect(landedMain([version, main], CARD)?.id).toBe(main.id);
  });
});
