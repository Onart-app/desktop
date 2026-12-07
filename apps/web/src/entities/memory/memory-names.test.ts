import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemoryPart } from '../../testing/fake-memory.ts';
import { lineOf, rowOf } from './memory-rows.ts';
import { tipOf } from './memory-tip.ts';
import { iconOfRole } from './role-look.ts';

const diffusion = fakeMemoryPart({
  key: 'StubUnet:0123456789abcdef',
  role: 'diffusion',
  name: 'Qwen-Image 2.1',
});
const AT = '2026-10-17T10:00:00.000Z';

describe('what a row calls its part, and what its tooltip adds', () => {
  it('keeps the cause and its clock off line 2 and in the tooltip, and says no time after «чекає черги» or a move to RAM', () => {
    const cause = { kind: 'room' as const, at: AT };
    const waiting = rowOf({ ...diffusion, state: 'waiting', cause: { kind: 'user', at: AT } });
    expect(waiting.tail).toEqual([]);
    // nor a bare time on an absent row after a click or a job (a cancelled load): only a cause with a word of its own keeps its clock
    expect(rowOf({ ...diffusion, cause: { kind: 'job', at: AT } }).tail).toEqual([]);
    const exited = rowOf({ ...diffusion, cause: { kind: 'engine-exit', at: AT } });
    expect(exited.tail[0]).toBe(w().web.entities.memory.failure.engine);
    expect(lineOf(exited)).toBe('6,7GB');
    expect(tipOf(diffusion, exited, []).split('\n')).toContain(exited.tail.join(' | '));
    expect(rowOf({ ...diffusion, state: 'offloading', cause }).tail).toEqual([
      w().web.entities.memory.row.causes.room,
    ]);
  });

  it('names a helper model’s row by what it does and the model that does it, never by a file or a node', () => {
    const cutout = fakeMemoryPart({
      key: 'cutout:1111111111111111',
      role: 'cutout',
      name: 'FeyNobg',
      models: [],
    });

    expect(rowOf(cutout).name).toBe(`${w().common.cutout} · FeyNobg`);
    // a part a model owns keeps its role's word alone
    expect(rowOf({ ...cutout, role: 'vae', models: ['flux1-dev'] }).name).toBe('VAE');
  });

  it('draws a part of a role with no look of its own with the generic icon and its own name', () => {
    const control = fakeMemoryPart({
      key: 'controlNet:1111111111111111',
      role: 'controlNet',
      name: 'Canny-Union',
      models: ['flux1-dev'],
    });

    expect(rowOf(control).icon).toBe('model-other');
    expect(rowOf(control).name).toBe('Canny-Union');
    // a name a role only inherits from the object prototype is no look either
    expect(iconOfRole('constructor')).toBe('model-other');
  });

  it('leads the tooltip with the name of the model, never a bare id, and repeats no fact the row or the tooltip already says', () => {
    const stub = { ...diffusion, name: 'Stub (no GPU)', file: 'stub', neededBy: 2, chosen: false };
    const row = rowOf(stub);
    expect(row.name).toBe('Stub (no GPU)');
    expect(tipOf(stub, row, []).split('\n')[0]).toBe('Stub (no GPU)');
    // line 2 is on screen: the tooltip holds only what the fit dropped from it
    expect(tipOf(stub, row, []).split('\n')).not.toContain(lineOf(row));
    expect(tipOf(stub, row, [], { ...row, figures: [] }).split('\n')).toContain(
      row.figures.join(' | '),
    );
    // the cause and its clock stand once: the newest transition says them, so no bare cause line stands over it
    const exited = rowOf({ ...stub, cause: { kind: 'engine-exit', at: AT } });
    const moves = [
      {
        key: stub.key,
        name: stub.name,
        from: 'loaded' as const,
        to: 'absent' as const,
        cause: { kind: 'engine-exit' as const, at: AT },
      },
    ];
    const lines = tipOf(stub, exited, moves).split('\n');
    expect(lines).not.toContain(exited.tail.join(' | '));
    expect(
      lines.filter((line) => line.includes(w().web.entities.memory.failure.engine)),
    ).toHaveLength(1);
  });
});
