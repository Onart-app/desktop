import { w } from '../../shared/i18n/index.ts';
import { describe, expect, it } from 'vitest';

import { dropSides } from '../../features/compose/index.ts';
import { actionRow } from './preview-actions.ts';

import type { ActionState } from './preview-actions.ts';

const FULL: ActionState = {
  trash: false,
  canPurge: true,
  hasRequest: true,
  canUpscale: true,
  canRefine: true,
  area: false,
  canReveal: true,
  anonymous: false,
};

const ids = (state: ActionState): string[] => actionRow(state).map((action) => action.id);
const reasons = (state: ActionState): Record<string, string | null> =>
  Object.fromEntries(actionRow(state).map((action) => [action.id, action.reason]));

describe('the viewer action row', () => {
  it('refuses «У референси» with the reason the panel gives and nothing else', () => {
    expect(reasons({ ...FULL, refReason: 'No room' }).ref).toBe('No room');
    expect(reasons(FULL).ref).toBeNull();
  });

  it('draws the same icons in the same order whatever the frame can do', () => {
    const worst: ActionState = {
      ...FULL,
      hasRequest: false,
      canUpscale: false,
      canRefine: false,
      canReveal: false,
    };
    expect(ids(worst)).toEqual(ids(FULL));
  });

  it('enables everything on a generated frame on the PC', () => {
    expect(Object.values(reasons(FULL)).every((reason) => reason === null)).toBe(true);
  });

  it('refuses with a reason what the state cannot do', () => {
    const state = reasons({
      ...FULL,
      hasRequest: false,
      canUpscale: false,
      canRefine: false,
      canReveal: false,
    });
    for (const id of ['prompt', 'variants', 'copy-params', 'detail', 'upscale', 'reveal']) {
      expect(state[id], id).toEqual(expect.any(String));
    }
    for (const id of ['ref', 'cutout', 'trash', 'save']) {
      expect(state[id], id).toBeNull();
    }
  });

  it('keeps every action in place in the area mode and refuses each with the mode’s reason', () => {
    const row = actionRow({ ...FULL, area: true });
    expect(row.map((action) => action.id)).toEqual(ids(FULL));
    expect(row.every((action) => action.reason === w().common.whileArea)).toBe(true);
  });

  it('keeps every action in place on a version still being drawn and refuses each with why', () => {
    const row = actionRow({ ...FULL, making: true });
    expect(row.map((action) => action.id)).toEqual(ids(FULL));
    expect(
      row.every((action) => action.reason === w().web.widgets.cPreview.refusal.stillMaking),
    ).toBe(true);
  });

  it('puts «Зберегти в колекцію…» where the anonymous session cannot reveal', () => {
    expect(ids({ ...FULL, anonymous: true }).at(-1)).toBe('move');
  });

  it('keeps every button of a trashed frame in its place, refuses what makes a new frame and ends «⋯» with the red delete', () => {
    const live = actionRow(FULL);
    const trash = actionRow({ ...FULL, trash: true });
    const place = (row: typeof live): string[] =>
      row.filter((action) => action.more !== true).map((action) => action.id);
    expect(place(trash)).toEqual([...place(live).slice(0, -1), 'restore']);
    expect(trash.filter((action) => action.more === true).map((action) => action.id)).toEqual([
      'upscale-to',
      'copy-params',
      'save',
      'reveal',
      'purge',
    ]);
    expect(trash.at(-1)).toMatchObject({ danger: true, reason: null });
    const refused = trash.filter((action) => action.reason !== null).map((action) => action.id);
    expect(refused).toEqual(['ref', 'variants', 'detail', 'upscale', 'cutout', 'upscale-to']);
    const guest = reasons({ ...FULL, trash: true, canPurge: false, canReveal: false });
    expect(guest.purge).toEqual(expect.any(String));
    expect(guest.reveal).toEqual(expect.any(String));
  });
});

describe('the viewer action row when the studio would refuse an act', () => {
  it('keeps trash in place and refuses it, with a reason, while a job reads the frame', () => {
    const row = reasons({ ...FULL, held: 'in-use' });
    expect(row.trash).not.toBeNull();
    expect(row.detail).toBeNull();
    expect(reasons({ ...FULL, held: 'moving' }).trash).not.toBe(row.trash);
    expect(reasons(FULL).trash).toBeNull();
  });

  it('refuses «Деталізувати» with the cause it is given, and the parameters copy with no clipboard', () => {
    const row = reasons({
      ...FULL,
      canRefine: false,
      detailReason: 'Type a prompt first',
      canCopy: false,
    });
    expect(row.detail).toBe('Type a prompt first');
    expect(row['copy-params']).not.toBeNull();
    expect(reasons({ ...FULL, canRefine: false }).detail).not.toBeNull();
  });
});

describe('the viewer’s «У референси» while the panel’s model edits from a base', () => {
  const REFUSED = 'Модель більше не бере';
  const row = (state: ActionState) =>
    actionRow({ ...state, editsBase: true }).find((a) => a.id === 'ref');

  it('offers the base and the reference with the drop’s own words and icons and their direct keys', () => {
    const places = row(FULL)?.places;
    expect(places?.map((place) => [place.key, place.icon, place.kbd])).toEqual([
      ['base', 'edit', 'E'],
      ['ref', 'ref-inspire', 'R'],
    ]);
    expect(places?.map((place) => place.label)).toEqual(dropSides().map((side) => side.label));
    expect(row(FULL)?.reason).toBeNull();
  });

  it('adds at once with a model that has no base: no places, the reference’s own reason', () => {
    expect(actionRow(FULL).find((a) => a.id === 'ref')?.places).toBeUndefined();
    expect(actionRow({ ...FULL, refReason: REFUSED }).find((a) => a.id === 'ref')?.reason).toBe(
      REFUSED,
    );
  });

  it('refuses only the reference of a full stack: the base acts and so does the button', () => {
    const spec = row({ ...FULL, refReason: REFUSED });
    expect(spec?.places?.map((place) => place.reason)).toEqual([null, REFUSED]);
    expect(spec?.reason).toBeNull();
  });

  it('disables the button, with the reference’s reason, only when neither place can act', () => {
    const spec = row({ ...FULL, trash: true, refReason: REFUSED });
    expect(spec?.places?.every((place) => place.reason !== null)).toBe(true);
    expect(spec?.reason).toEqual(expect.any(String));
    expect(spec?.reason).toBe(spec?.places?.[1]?.reason);
    expect(row({ ...FULL, area: true })?.reason).toBe(w().common.whileArea);
  });
});
