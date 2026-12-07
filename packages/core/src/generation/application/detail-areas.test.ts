import { AREA_CHANNELS, AREA_MIN } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { detailOf } from './detail-areas.ts';

import type { AreaChannel, GenerationRequest } from '@onart/contracts';
import type { ReadMaskChannel } from './detail-areas.ts';

/** A reader of a mask 8 px tall that holds `areas` painted columns, each 4 px wide and 4 px from the next; it records the channels read. */
const reader = (areas: number, read: AreaChannel[] = []): ReadMaskChannel => {
  const width = areas * 8 + 8;
  return (_ref, channel) => {
    read.push(channel);
    const values = new Uint8Array(width * 8);
    for (let at = 0; at < areas; at += 1) {
      for (let y = 0; y < 8; y += 1) {
        values.fill(AREA_MIN, y * width + 8 * at + 2, y * width + 8 * at + 6);
      }
    }
    return Promise.resolve({ width, height: 8, values });
  };
};

const ask = (detail: GenerationRequest['detail']): Pick<GenerationRequest, 'detail' | 'mask'> => ({
  mask: 'ast_0000000002',
  ...(detail === undefined ? {} : { detail }),
});

describe('detailOf', () => {
  it('reads the detail channel of the mask and takes the default strength when the request names none', async () => {
    const read: AreaChannel[] = [];

    const detail = await detailOf(reader(2, read), ask({}));

    expect(read).toEqual([AREA_CHANNELS.detail]);
    expect(detail?.strength).toBe(0.5);
    expect(detail?.boxes).toHaveLength(2);
    expect((await detailOf(reader(1), ask({ strength: 0.7 })))?.strength).toBe(0.7);
  });

  describe('the strength of a small area', () => {
    /** A mask with one 30 px square and one 200 px square, apart. */
    const sizes: ReadMaskChannel = () => {
      const width = 400;
      const values = new Uint8Array(width * 300);
      for (const [left, top, side] of [
        [10, 10, 30],
        [100, 50, 200],
      ] as const) {
        for (let y = top; y < top + side; y += 1) {
          values.fill(AREA_MIN, y * width + left, y * width + left + side);
        }
      }
      return Promise.resolve({ width, height: 300, values });
    };

    it('resolves a 30 px area at 0.65 and a 200 px one at 0.5 when the request names none', async () => {
      const detail = await detailOf(sizes, ask({}));

      expect(detail?.boxes.map((box) => box.strength)).toEqual([0.65, undefined]);
      expect(detail?.strength).toBe(0.5);
    });

    it('keeps the strength the request names for every area', async () => {
      const detail = await detailOf(sizes, ask({ strength: 0.4 }));

      expect(detail?.strength).toBe(0.4);
      expect(detail?.boxes.map((box) => box.strength)).toEqual([undefined, undefined]);
    });
  });

  it('asks nothing of a request with no detail areas', async () => {
    expect(await detailOf(reader(1), ask(undefined))).toBeUndefined();
  });

  describe('the text of each area', () => {
    const own = (at: number, prompt: string) => ({
      bounds: { x: 2 + 8 * at, y: 0, width: 4, height: 8 },
      prompt,
    });

    it('is its own entry, matched by the area’s own bounds, else the shared prompt, else none', async () => {
      const detail = await detailOf(
        reader(3),
        ask({ prompt: 'shared', areas: [own(2, 'third car'), own(0, 'first car')] }),
      );

      expect(detail?.boxes.map((box) => box.prompt)).toEqual(['first car', 'shared', 'third car']);
      const bare = await detailOf(reader(3), ask({ areas: [own(1, 'middle')] }));
      expect(bare?.boxes.map((box) => box.prompt)).toEqual([undefined, 'middle', undefined]);
      // a read of the boxes alone resolves to the boxes it always did: no `prompt` key; the detail default fills an area with none
      expect((await detailOf(reader(1), ask({})))?.boxes[0]).not.toHaveProperty('prompt');
      const defaulted = await detailOf(reader(2), ask({ areas: [own(1, 'middle')] }), 'default');
      expect(defaulted?.boxes.map((box) => box.prompt)).toEqual(['default', 'middle']);
    });

    it('is refused when an entry’s bounds match no area, or two entries name one area', async () => {
      const missed = { bounds: { x: 3, y: 0, width: 4, height: 8 }, prompt: 'lost' };

      await expect(
        detailOf(reader(2), ask({ areas: [own(0, 'a'), missed] })),
      ).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        details: { reason: 'detail-area-missed', index: 1 },
      });
      await expect(
        detailOf(reader(2), ask({ areas: [own(1, 'a'), own(1, 'b')] })),
      ).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        details: { reason: 'detail-area-twice', index: 1 },
      });
    });
  });

  it('refuses a mask with no detail area', async () => {
    await expect(detailOf(reader(0), ask({}))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'detail-empty' },
    });
  });
});
