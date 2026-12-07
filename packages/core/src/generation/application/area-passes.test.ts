import { AREA_MIN } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { areaPassesOf } from './area-passes.ts';

import type { AreaChannel, AreaKind } from '@onart/contracts';
import type { AreaDefaults } from './area-passes.ts';
import type { ReadMaskChannel } from './detail-areas.ts';

const TEXTS: Record<AreaKind, string> = {
  remove: 'default remove',
  edit: 'default fix',
  detail: 'default detail',
};
const AREA_EDIT: AreaDefaults = { texts: TEXTS, areaEdit: true };

/** A reader of a 4 × 4 mask whose painted channels each hold one area; it records the channels read. */
const reader =
  (painted: readonly AreaChannel[], read: AreaChannel[] = []): ReadMaskChannel =>
  (_ref, channel) => {
    read.push(channel);
    const values = new Uint8Array(16);
    if (painted.includes(channel)) {
      values.fill(AREA_MIN, 5, 7);
    }
    return Promise.resolve({ width: 4, height: 4, values });
  };

const ask = (change: { prompt?: string; remove?: object; detail?: object }) => ({
  prompt: '',
  mask: 'ast_0000000002' as const,
  ...change,
});

describe('areaPassesOf', () => {
  it('runs the fix and remove defaults for remove and fix areas with no prompt', async () => {
    const passes = await areaPassesOf(reader(['red', 'blue']), ask({ remove: {} }), AREA_EDIT);

    expect(passes.prompt).toBe('default fix');
    expect(passes.remove).toEqual({ prompt: 'default remove', fix: true });
  });

  it('gives the prompt to the fix areas only: the remove areas take their own text, else the default, whatever the prompt names', async () => {
    const both = await areaPassesOf(
      reader(['red', 'blue']),
      ask({ prompt: 'a red hat', remove: {} }),
      AREA_EDIT,
    );
    const only = await areaPassesOf(
      reader(['blue']),
      ask({ prompt: 'a lamp on a table', remove: {} }),
      AREA_EDIT,
    );
    const own = await areaPassesOf(
      reader(['red', 'blue']),
      ask({ prompt: 'a red hat', remove: { prompt: 'the lamp' } }),
      AREA_EDIT,
    );

    expect([both.prompt, both.remove?.prompt]).toEqual(['a red hat', 'default remove']);
    expect(only.remove).toEqual({ prompt: 'default remove', fix: false });
    expect([own.prompt, own.remove?.prompt]).toEqual(['a red hat', 'the lamp']);
  });

  it('gives the edit and remove passes the feather of their smallest area, and none where every area is 300 px or more', async () => {
    const squares = (sides: Partial<Record<AreaChannel, number>>): ReadMaskChannel => {
      const frame = 400;
      return (_ref, channel) => {
        const values = new Uint8Array(frame * frame);
        const side = sides[channel] ?? 0;
        for (let y = 0; y < side; y += 1) {
          values.fill(AREA_MIN, y * frame, y * frame + side);
        }
        return Promise.resolve({ width: frame, height: frame, values });
      };
    };
    const feather = async (sides: Partial<Record<AreaChannel, number>>) =>
      (await areaPassesOf(squares(sides), ask({}), AREA_EDIT)).feather;

    expect(await feather({ red: 35, blue: 2 })).toEqual({ edit: 3, remove: 2 });
    expect(await feather({ red: 35 })).toEqual({ edit: 3 });
    expect(await feather({ red: 300, blue: 300 })).toBeUndefined();
  });

  it('marks detail areas alone when the mask holds no edit or remove area, in a mode that repaints an area only', async () => {
    const alone = await areaPassesOf(reader(['green']), ask({ detail: {} }), AREA_EDIT);
    const withEdit = await areaPassesOf(reader(['green', 'red']), ask({ detail: {} }), AREA_EDIT);
    const withRemove = await areaPassesOf(
      reader(['green', 'blue']),
      ask({ detail: {} }),
      AREA_EDIT,
    );
    const noMaskMode = await areaPassesOf(reader(['green']), ask({ detail: {} }), {
      ...AREA_EDIT,
      areaEdit: false,
    });

    expect(alone.detail?.alone).toBe(true);
    expect(withEdit.detail).not.toHaveProperty('alone');
    expect(withRemove.detail).not.toHaveProperty('alone');
    expect(noMaskMode.detail).not.toHaveProperty('alone');
  });

  it('details the green areas of a mask-mode request with no detail, at the defaults, and runs no edit pass for them', async () => {
    const green = await areaPassesOf(reader(['green']), ask({}), AREA_EDIT);
    const mixed = await areaPassesOf(reader(['green', 'red']), ask({}), AREA_EDIT);
    const noMaskMode = await areaPassesOf(reader(['green']), ask({}), {
      ...AREA_EDIT,
      areaEdit: false,
    });

    expect(green.detail).toMatchObject({ alone: true, boxes: [{ prompt: 'default detail' }] });
    expect(green.detail?.strength).toBeGreaterThan(0);
    expect(mixed.detail).not.toHaveProperty('alone');
    expect(mixed.detail?.boxes).toHaveLength(1);
    expect(noMaskMode.detail).toBeUndefined();
  });

  it('refuses a mask-mode request whose mask paints no area, and asks nothing of a mode with no area edit', async () => {
    await expect(areaPassesOf(reader([]), ask({}), AREA_EDIT)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'empty-mask' },
    });
    await expect(
      areaPassesOf(reader([]), ask({}), { ...AREA_EDIT, areaEdit: false }),
    ).resolves.toMatchObject({ detail: undefined });
  });

  it('gives a detail area its own text, else the detail text, else the detail default, never the prompt', async () => {
    const bare = await areaPassesOf(
      reader(['green']),
      ask({ prompt: 'frame', detail: {} }),
      AREA_EDIT,
    );
    const shared = await areaPassesOf(
      reader(['green']),
      ask({ prompt: 'frame', detail: { prompt: 'sharper' } }),
      AREA_EDIT,
    );

    expect(bare.detail?.boxes.map((box) => box.prompt)).toEqual(['default detail']);
    expect(shared.detail?.boxes.map((box) => box.prompt)).toEqual(['sharper']);
    expect(bare.prompt).toBe('frame');
  });

  it('keeps an empty prompt where the request edits no area, and asks the mask nothing without remove areas', async () => {
    const read: AreaChannel[] = [];

    const passes = await areaPassesOf(reader([], read), ask({}), { ...AREA_EDIT, areaEdit: false });

    expect(passes).toEqual({ prompt: '', detail: undefined, remove: undefined });
    expect(read).toEqual([]);
  });

  it('finds remove areas in the mask itself, whoever painted it, and none in a mask without blue areas', async () => {
    const found = await areaPassesOf(reader(['red', 'blue']), ask({}), AREA_EDIT);
    const none = await areaPassesOf(reader(['red']), ask({ prompt: 'a red hat' }), AREA_EDIT);

    expect(found.remove).toEqual({ prompt: 'default remove', fix: true });
    expect(none.remove).toBeUndefined();
    expect(none.prompt).toBe('a red hat');
  });

  it('refuses remove areas on a mask that holds none in its blue channel', async () => {
    await expect(
      areaPassesOf(reader(['red']), ask({ remove: {} }), AREA_EDIT),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'remove-empty' },
    });
  });
});
