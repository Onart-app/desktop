import { describe, expect, it } from 'vitest';

import { qwenInfo, stubInfo, withoutLimits } from '../../testing/fake-models.ts';
import {
  addToRefs,
  baseAppliedAfter,
  carriedOver,
  modelSettings,
  moveInRefs,
  removeFromRefs,
  restoreToRefs,
  sweepUrls,
} from './draft-logic.ts';

import type { DraftRef } from './draft-logic.ts';
import type { AssetId, FrameId } from '@onart/contracts';

const ref = (id: string): DraftRef => ({
  kind: id.startsWith('frm') ? 'frame' : 'asset',
  id: id as FrameId | AssetId,
  name: id,
  thumb: `thumb:${id}`,
});
const A = ref('frm_000000000a');
const B = ref('frm_000000000b');
const C = ref('ast_000000000c');
const ids = (list: { refs: DraftRef[] }): string[] => list.refs.map((entry) => entry.id.slice(-1));

describe('addToRefs', () => {
  it('appends new references and reports a duplicate by its place', () => {
    const first = addToRefs({ refs: [], base: false }, [A, B], false);
    expect(ids(first)).toEqual(['a', 'b']);
    expect(first.added).toHaveLength(2);

    const again = addToRefs(first, [B], false);
    expect(ids(again)).toEqual(['a', 'b']);
    expect(again.added).toEqual([]);
    expect(again.existing).toBe(1);
  });

  it('makes a new frame the base at the front', () => {
    const out = addToRefs({ refs: [A], base: false }, [B], true);
    expect(ids(out)).toEqual(['b', 'a']);
    expect(out.base).toBe(true);
  });

  it('moves a frame that is already there to the front as the base', () => {
    const out = addToRefs({ refs: [A, B, C], base: false }, [C], true);
    expect(ids(out)).toEqual(['c', 'a', 'b']);
    expect(out).toMatchObject({ base: true, added: [], existing: 2 });
  });

  it('replaces a base that was there: it leaves the row, the other references stay', () => {
    const out = addToRefs({ refs: [A, B], base: true }, [C], true);
    expect(ids(out)).toEqual(['c', 'b']);
    expect(out.base).toBe(true);
    // the base put in again, or a reference of the row made the base, drops the old one all the same
    expect(ids(addToRefs({ refs: [A, B], base: true }, [A], true))).toEqual(['a', 'b']);
    expect(ids(addToRefs({ refs: [A, B, C], base: true }, [C], true))).toEqual(['c', 'b']);
  });

  it('does not change the list it was given', () => {
    const list = { refs: [A], base: false };
    addToRefs(list, [B], true);
    expect(ids(list)).toEqual(['a']);
  });
});

describe('removeFromRefs', () => {
  it('removes by id and keeps the base while the base stays', () => {
    expect(ids(removeFromRefs({ refs: [A, B], base: true }, [B.id]))).toEqual(['a']);
    expect(removeFromRefs({ refs: [A, B], base: true }, [B.id]).base).toBe(true);
  });

  it('drops edit mode with the base, so the next picture is never edited unasked, and keeps it when another one goes', () => {
    expect(removeFromRefs({ refs: [A, B], base: true }, [A.id])).toEqual({
      refs: [B],
      base: false,
    });
    expect(removeFromRefs({ refs: [A, B], base: true }, [B.id])).toEqual({ refs: [A], base: true });
    expect(removeFromRefs({ refs: [A], base: true }, [A.id])).toEqual({ refs: [], base: false });
    expect(removeFromRefs({ refs: [A, B], base: false }, [A.id]).base).toBe(false);
  });
});

describe('restoreToRefs', () => {
  it('puts a removed reference back at its place and edit mode back on, once', () => {
    const gone = removeFromRefs({ refs: [A, B, C], base: true }, [A.id, B.id, C.id]);
    const back = restoreToRefs(gone, B, 0, true);
    expect(back).toEqual({ refs: [B], base: true });
    expect(restoreToRefs(back, B, 0, true)).toBe(back);
    expect(ids(restoreToRefs({ refs: [A, C], base: false }, B, 1, false))).toEqual(['a', 'b', 'c']);
    expect(ids(restoreToRefs({ refs: [A], base: false }, B, 9, false))).toEqual(['a', 'b']);
  });
});

describe('moveInRefs', () => {
  it('reorders the references, clamped to the row, and leaves edit mode as it was', () => {
    const moved = moveInRefs({ refs: [A, B, C], base: true }, 2, 0);
    expect(ids(moved)).toEqual(['c', 'a', 'b']);
    expect(moved.base).toBe(true);
    expect(ids(moveInRefs({ refs: [A, B, C], base: false }, 0, 9))).toEqual(['b', 'c', 'a']);
  });
});

describe('modelSettings', () => {
  const now = { aspect: '16:9', negativeOn: true, transparent: true };

  it('keeps what the new model takes and starts its sampler and scheduler', () => {
    expect(modelSettings(qwenInfo(), now)).toEqual({
      modelId: 'qwen-image-2.1',
      sampler: 'euler',
      scheduler: 'simple',
      params: {},
      startImage: false,
      strength: null,
      loras: [],
      aspect: '16:9',
      negativeOn: true,
      transparent: true,
    });
  });

  it('switches off what the model cannot do and picks an aspect it offers', () => {
    const stub = modelSettings(stubInfo(), { ...now, aspect: '5:4' });
    expect(stub).toMatchObject({
      modelId: 'stub',
      sampler: null,
      scheduler: null,
      aspect: '1:1',
      negativeOn: true,
      transparent: false,
    });
    const noNegative = { ...stubInfo(), supports: { ...stubInfo().supports, negative: false } };
    expect(modelSettings(noNegative, now).negativeOn).toBe(false);
  });
});

describe('baseAppliedAfter', () => {
  it('holds while the first reference is the one the applied parameters named, and only if it was applied', () => {
    expect(baseAppliedAfter(true, [A], [A, B])).toBe(true);
    expect(baseAppliedAfter(true, [A, B], [B, A])).toBe(false);
    expect(baseAppliedAfter(true, [A], [])).toBe(false);
    expect(baseAppliedAfter(true, [], [A])).toBe(false);
    expect(baseAppliedAfter(false, [A], [A])).toBe(false);
  });
});

describe('sweepUrls', () => {
  const blob = (id: string): DraftRef => ({ ...ref(id), thumb: `blob:${id}` });
  const U = blob('ast_000000000d');
  const row = (at: number, state = 'done') => ({ at, state });

  it('keeps a URL while a reference holds it, and one a live row recorded meanwhile can bring back', () => {
    const held = new Map([[U.thumb, { since: 10, left: null }]]);
    expect(sweepUrls(held, [U], [], 50)).toEqual({ held, revoke: [] });
    const left = sweepUrls(held, [], [row(30)], 50);
    expect(left.revoke).toEqual([]);
    expect(left.held.get(U.thumb)).toEqual({ since: 10, left: 50 });
  });

  it('revokes a URL once no reference holds it and no live row of its time is left', () => {
    const held = new Map([[U.thumb, { since: 10, left: 50 }]]);
    // the rows around it are older, newer, or dead: none can bring the reference back
    expect(sweepUrls(held, [], [row(5), row(60), row(30, 'dead')], 70).revoke).toEqual([U.thumb]);
    expect(sweepUrls(held, [], [], 70).held.size).toBe(0);
  });

  it('takes a URL back under the references when an undo returned it', () => {
    const held = new Map([[U.thumb, { since: 10, left: 50 }]]);
    expect(sweepUrls(held, [U], [row(30)], 70).held.get(U.thumb)).toEqual({
      since: 10,
      left: null,
    });
  });
});

describe('carriedOver', () => {
  const held = {
    steps: 40,
    size: { width: 1800, height: 1000 },
    sizeLocked: true,
    sizeRatio: 1.8,
    sizeBase: null,
    sizeLong: true,
  };

  it('keeps the steps inside the new model’s range and scales the sides into its limits, shape kept, whole pixels', () => {
    expect(carriedOver({ ...held, steps: 15 }, stubInfo())).toEqual({
      steps: 15,
      size: { width: 1024, height: 569 },
      sizeLocked: true,
      sizeRatio: 1.8,
      sizeBase: null,
      sizeLong: true,
    });
  });

  it('leaves what the model cannot hold to its profile', () => {
    const none = {
      steps: 0,
      size: null,
      sizeLocked: true,
      sizeRatio: null,
      sizeBase: null,
      sizeLong: false,
    };
    expect(carriedOver({ ...held, steps: 40 }, stubInfo())).not.toHaveProperty('steps');
    expect(carriedOver(none, qwenInfo())).toEqual({});
    expect(carriedOver(held, withoutLimits(qwenInfo()))).toEqual({ steps: 40 });
  });

  it('carries the «Розмір» that was chosen when no sides were set', () => {
    const base = { ...held, size: null, sizeBase: 1536 };
    expect(carriedOver(base, qwenInfo())).toMatchObject({ size: null, sizeBase: 1536 });
  });
});
