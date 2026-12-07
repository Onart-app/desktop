import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { creditWords, useEngineAct } from '../../shared/lib/index.ts';
import { generateGateOf } from './generate-gate.ts';
import { modelNeedsPicture } from './mode.ts';

import type { Readiness } from '../../entities/environment/index.ts';
import type { GenerateGateFacts } from './generate-gate.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});

const ready: GenerateGateFacts = {
  lost: false,
  ready: true,
  away: false,
  needsPicture: false,
  fetching: null,
  readiness: { kind: 'ready' },
  modelHint: null,
  borrowed: null,
  onPc: true,
};

describe('whether «Згенерувати» can start', () => {
  it('takes a press when nothing is in the way', () => {
    expect(generateGateOf(ready)).toEqual({ disabled: false, hint: '', act: null });
  });

  it.each([
    ['the backend is lost', { lost: true }],
    ['no project could take the frame', { ready: false }],
    ['the draft’s model is away (its drive is offline)', { away: true }],
    [
      'the engine is being installed',
      { readiness: { kind: 'engine-installing', index: 1, total: 4 } },
    ],
  ] as const)('is disabled, and says why, when %s', (_, facts) => {
    const gate = generateGateOf({ ...ready, ...facts });
    expect(gate.disabled).toBe(true);
    expect(gate.hint).not.toBe('');
  });

  it.each(['limit-reached', 'price-unknown'] as const)(
    'is disabled with the words of the state when the request stands in `%s`',
    (credit) => {
      expect(generateGateOf({ ...ready, credit })).toEqual({
        disabled: true,
        hint: creditWords(credit).text,
        act: null,
      });
    },
  );

  it('says a model needs a picture before what a send would meet later, and keeps the press', () => {
    const needs = { ...ready, needsPicture: true, modelHint: 'Модель не в памʼяті' };
    expect(generateGateOf(needs)).toEqual({
      disabled: false,
      hint: modelNeedsPicture(),
      act: null,
    });
  });

  it('keeps the press that offers the download on the PC, and refuses it on another device', () => {
    const missing: Readiness = { kind: 'engine-absent' };
    const files: Readiness = { kind: 'files-missing', files: [], bytes: 1, local: false };
    for (const readiness of [missing, files]) {
      const here = generateGateOf({ ...ready, readiness });
      expect(here.disabled).toBe(false);
      expect(here.hint).not.toBe('');
      expect(generateGateOf({ ...ready, readiness, onPc: false }).disabled).toBe(true);
    }
  });

  it('leaves a model out of memory a press (the offer follows) with the fact in the tooltip', () => {
    const gate = generateGateOf({
      ...ready,
      modelHint: w().web.entities.memory.view.modelNotLoaded,
    });
    expect(gate.disabled).toBe(false);
    expect(gate.hint).toBe(w().web.entities.memory.view.modelNotLoaded);
  });

  it('is disabled with the right’s reason first, whatever else is in the way, while another device may not generate', () => {
    expect(generateGateOf({ ...ready, held: 'Off on the PC' })).toEqual({
      disabled: true,
      hint: 'Off on the PC',
      act: null,
    });
    expect(generateGateOf({ ...ready, lost: true, held: 'Off on the PC' }).hint).toBe(
      'Off on the PC',
    );
    expect(generateGateOf({ ...ready, held: null }).disabled).toBe(false);
  });

  it('offers the servers, never the download, for a missing engine on a PC with no video card', () => {
    const missing: Readiness = { kind: 'engine-absent' };
    const gate = generateGateOf({ ...ready, readiness: missing, act: 'connect-server' });
    expect(gate).toEqual({
      disabled: false,
      hint: w().web.entities.environment.hardware.titleNone,
      act: 'connect-server',
    });
    expect(generateGateOf({ ...ready, readiness: missing, act: 'download' }).act).toBe('download');
    // the tier the studio last said decides when the panel passes none
    useEngineAct().keep('none');
    expect(generateGateOf({ ...ready, readiness: missing }).act).toBe('connect-server');
    expect(generateGateOf({ ...ready, readiness: { kind: 'no-model' } }).act).toBeNull();
  });
});
