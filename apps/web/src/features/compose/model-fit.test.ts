import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { qwenInfo, stubInfo, withAreaMode, withGuidedMode } from '../../testing/fake-models.ts';
import { fitToModel } from './model-fit.ts';

import type { DraftRef } from './draft-logic.ts';
import type { HeldFit } from './model-fit.ts';
import type { AssetId, FrameId, ModelInfo } from '@onart/contracts';

const ref = (id: string): DraftRef => ({
  kind: 'frame',
  id: id as FrameId | AssetId,
  name: id,
  thumb: '',
});
/** The words the panel says of what went, as the words table has them. */
const lost = {
  base: (): string => w().web.features.compose.chip.base,
  area: (): string => w().common.area,
  refs: (count: number): string => w().web.features.compose.refs.lost(count),
  startImage: (): string => w().common.startWords.image,
  named: (input: string, count: number): string =>
    `${w().common.imageInputs[input] ?? input} (${String(count)})`,
};
const everyPicture = (): string[] => [lost.base(), lost.area(), lost.refs(1)];
const BASE = ref('frm_base000001');
const ONE = ref('frm_ref0000001');
const TWO = ref('frm_ref0000002');
const THREE = ref('frm_ref0000003');
const MASK = { id: 'ast_mask000001' as AssetId, width: 1024, height: 1024 };

/** What his draft held on Qwen-Image 2.1 with an area edit: a base with its painted area, and a reference. */
const held = (over: Partial<HeldFit> = {}): HeldFit => ({
  refs: [BASE, ONE],
  base: true,
  baseApplied: false,
  mask: MASK,
  startImage: false,
  images: {},
  loras: [],
  ...over,
});

/** A model that is text to image only: no edit, no area, no references. */
const textOnly = (): ModelInfo => ({ ...qwenInfo(), modes: qwenInfo().modes.slice(0, 1) });

/** A model that takes references to be inspired by, with no edit from a base and no area. */
const refsOnly = (): ModelInfo => ({
  ...qwenInfo(),
  modes: [
    qwenInfo().modes[0],
    {
      name: 'ref',
      label: 'References',
      inputs: { refs: { min: 0, max: 2 }, init: false, mask: false },
    },
  ] as ModelInfo['modes'],
});

describe('fitToModel', () => {
  it('takes nothing out where the model takes all the draft holds', () => {
    const fit = fitToModel(withAreaMode(qwenInfo()), held());
    expect(fit.dropped).toEqual([]);
    expect(fit.values).toMatchObject({ refs: [BASE, ONE], base: true, mask: MASK });
  });

  it('empties the draft of a base, its area and a reference on a model with no edit, area or references', () => {
    const fit = fitToModel(textOnly(), held());
    expect(fit.values).toEqual({
      refs: [],
      base: false,
      baseApplied: false,
      mask: null,
      images: {},
    });
    expect(fit.dropped).toEqual(everyPicture());
  });

  it('takes the area out alone where the model edits from a base but has no area mode', () => {
    const fit = fitToModel(qwenInfo(), held());
    expect(fit.values).toMatchObject({ refs: [BASE, ONE], base: true, mask: null });
    expect(fit.dropped).toEqual([lost.area()]);
  });

  it('takes the base and its area out where the model has no edit, and keeps the references it takes', () => {
    const fit = fitToModel(refsOnly(), held({ refs: [BASE, ONE, TWO, THREE] }));
    expect(fit.values).toMatchObject({ refs: [ONE, TWO], base: false, mask: null });
    expect(fit.dropped).toEqual(everyPicture());
  });

  it('takes references past what the model takes, the last first', () => {
    const fit = fitToModel(
      stubInfo(),
      held({ refs: [ONE, TWO, THREE, BASE], base: false, mask: null }),
    );
    expect(fit.values.refs).toEqual([ONE, TWO, THREE]);
    expect(fit.dropped).toEqual([lost.refs(1)]);
  });

  it('takes the start image out where the model has no image-to-image mode', () => {
    expect(
      fitToModel(refsOnly(), held({ base: false, mask: null, startImage: true })).dropped,
    ).toEqual([lost.startImage()]);
    expect(fitToModel(qwenInfo(), held({ mask: null, startImage: true })).dropped).toEqual([]);
  });

  it('keeps the named pictures an input takes and takes the rest, by input', () => {
    const images = { control: [ONE, TWO], style: [THREE] };
    const fit = fitToModel(
      withGuidedMode(stubInfo()),
      held({ base: false, mask: null, refs: [], images }),
    );
    expect(fit.values.images).toEqual({ control: [ONE] });
    expect(fit.dropped).toEqual([lost.named('control', 1), lost.named('style', 1)]);
  });

  it('says the LoRAs go with the switch', () => {
    const fit = fitToModel(
      qwenInfo(),
      held({ mask: null, loras: [{ name: 'a.safetensors', strength: 1 }] }),
    );
    expect(fit.dropped).toEqual(['LoRA (1)']);
  });
});
