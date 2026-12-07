import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, rpc, stopFakeStudio } from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const FRAME = 'frm_0123456789';

describe('onart pp refusals', () => {
  it('hands an agent the typed refusals of an act that cannot act: no model of the kind, nothing to whiten', async () => {
    const refusal = (data: Record<string, unknown>) =>
      rpc(409, { defined: true, code: 'CONFLICT', status: 409, message: 'refused', data });
    const noModel = await fakeStudio(refusal({ reason: 'no-helper', kind: 'cutout' }));
    const cutout = await gen(['pp', 'cutout', FRAME], { ONART_URL: noModel });
    const white = await fakeStudio(refusal({ reason: 'nothing-to-whiten', ground: 'not-white' }));
    const whiten = await gen(['pp', 'whiten', FRAME], { ONART_URL: white });

    expect(cutout.exitCode).toBe(1);
    expect(cutout.json).toMatchObject({
      error: {
        code: 'CONFLICT',
        details: { reason: 'no-helper', kind: 'cutout' },
        next: 'onart helpers --kind cutout',
      },
    });
    expect(whiten.exitCode).toBe(1);
    expect(whiten.json).toMatchObject({
      error: { code: 'CONFLICT', details: { reason: 'nothing-to-whiten', ground: 'not-white' } },
    });
  });
});
