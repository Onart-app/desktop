import { describe, expect, it } from 'vitest';

import { refsRefusalOf, refsZoneOf } from './intake-doors.ts';
import { pickMode, refsFull } from './mode.ts';
import { qwenInfo, stubInfo } from '../../testing/fake-models.ts';

/** The facts of `refsRefusalOf` for the stub model (it takes three references) holding `held`. */
const stubWith = (held: string[], ids: string[]) => {
  const info = stubInfo();
  return { info, choice: pickMode(info, held.length, false), held, ids };
};

describe('why a picture cannot join the references', () => {
  it('says nothing until the model list is read', () => {
    expect(refsRefusalOf({ info: undefined, choice: null, held: [], ids: ['a'] })).toBeNull();
  });

  it('refuses every picture when the model takes no references', () => {
    const info = { ...qwenInfo(), modes: qwenInfo().modes.slice(0, 1) };
    expect(refsRefusalOf({ info, choice: pickMode(info, 0, false), held: [], ids: ['a'] })).toBe(
      'none',
    );
  });

  it('refuses a picture a full stack has no room for, but not one it holds already', () => {
    const held = ['a', 'b', 'c'];
    expect(refsRefusalOf(stubWith(held, ['d']))).toBe('full');
    expect(refsRefusalOf(stubWith(held, ['b', 'd']))).toBe('full');
    expect(refsRefusalOf(stubWith(held, ['b']))).toBe('there');
    expect(refsRefusalOf(stubWith(['a'], ['d']))).toBeNull();
  });
});

describe('what the references zone offers', () => {
  const room = {
    takes: true,
    full: false,
    aimable: false,
    hasProject: true,
    carried: null,
    held: [],
  };

  it('lights for frames and files while there is room and a project', () => {
    expect(refsZoneOf(room)).toEqual({ accepts: ['frame', 'file'], addReason: null });
  });

  it('does not light for anything when the model takes no references', () => {
    expect(refsZoneOf({ ...room, takes: false })).toEqual({ accepts: [], addReason: null });
  });

  it('stays unlit when the row is full, unless the base side still takes a picture; the add button says why', () => {
    const full = { ...room, full: true };
    expect(refsZoneOf(full)).toMatchObject({ accepts: [], addReason: refsFull() });
    expect(refsZoneOf({ ...full, aimable: true }).accepts).toEqual(['frame', 'file']);
  });

  it('stays unlit for frames that are all among the references already', () => {
    const there = { ...room, held: ['a', 'b'], carried: ['b'] };
    expect(refsZoneOf(there).accepts).toEqual(['file']);
    expect(refsZoneOf({ ...there, carried: ['b', 'c'] }).accepts).toEqual(['frame', 'file']);
  });

  it('keeps files out when no project could keep them, and refuses the add button', () => {
    const none = refsZoneOf({ ...room, hasProject: false });
    expect(none.accepts).toEqual(['frame']);
    expect(none.addReason).not.toBeNull();
  });
});
