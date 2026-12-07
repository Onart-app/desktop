import { describe, expect, it } from 'vitest';

import { qwenInfo } from '../../testing/fake-models.ts';
import { fillEdits } from './fill-values.ts';
import { resetSize } from './size.ts';

import type { FillContext } from './fill-values.ts';
import type { UiFill } from '@onart/contracts';

const at = (): FillContext => ({
  info: qwenInfo(),
  longSide: 1024,
  size: resetSize('1:1'),
  params: {},
});

const edits = (fill: UiFill, context = at()) => fillEdits(fill, context);

describe('the fields of a window fill', () => {
  it('turns count, seed, steps, cfg, sampler and LoRAs into the draft values; a seed is fixed', () => {
    expect(
      edits({
        count: 3,
        seed: '42',
        steps: 30,
        cfg: 2,
        sampler: 'heun',
        loras: [{ name: 'a.safetensors' }, { name: 'b.safetensors', strength: 0.5 }],
      }),
    ).toEqual({
      values: {
        count: 3,
        seed: '42',
        seedFixed: true,
        steps: 30,
        cfg: 2,
        sampler: 'heun',
        loras: [
          { name: 'a.safetensors', strength: 1 },
          { name: 'b.safetensors', strength: 0.5 },
        ],
      },
    });
  });

  it('lays an aspect, an exact size and a side on the size math the sliders use', () => {
    const wide = edits({ aspect: '16:9' });
    expect(wide).toMatchObject({ values: { aspect: '16:9', sizeLocked: true, ratioPicked: true } });
    const exact = edits({ width: 1024, height: 768 });
    expect(exact).toMatchObject({ values: { aspect: '4:3', size: { width: 1024, height: 768 } } });
    const side = edits({ width: 1536 });
    expect(side).toMatchObject({ values: { size: { width: 1536, height: 1536 } } });
  });

  it('refuses, with what the model offers, a value it cannot take, and writes nothing', () => {
    expect(edits({ aspect: '7:3' })).toEqual({
      refused: expect.stringContaining('offered: 16:9, 4:3') as string,
    });
    expect(edits({ sampler: 'nope' })).toMatchObject({
      refused: expect.stringContaining('heun') as string,
    });
    expect(edits({ width: 99999 })).toMatchObject({
      refused: expect.stringContaining('px') as string,
    });
    expect(edits({ params: { missing: 1 } })).toMatchObject({
      refused: expect.stringContaining('takes no parameter missing') as string,
    });
    expect(edits({ steps: 500 })).toMatchObject({
      refused: expect.stringContaining('1..60') as string,
    });
  });
});
