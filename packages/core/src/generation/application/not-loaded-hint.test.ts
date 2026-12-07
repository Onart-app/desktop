import { describe, expect, it } from 'vitest';

import { notLoadedHint } from './not-loaded-hint.ts';

const LOAD = 'onart load qwen';
const ENCODER = [{ role: 'textEncoder' as const }, { role: 'vae' as const }];

describe('notLoadedHint', () => {
  it('is the load itself while no «Автоматично» switch is on, or nothing reads them', () => {
    const off = { diffusion: false, aux: false, llm: false };

    expect(notLoadedHint(LOAD, ENCODER, off)).toBe(LOAD);
    expect(notLoadedHint(LOAD, ENCODER, undefined)).toBe(LOAD);
  });

  it('names the switch of the group of a missing part when another group loads by itself', () => {
    const mixed = { diffusion: true, aux: false, llm: false };

    expect(notLoadedHint(LOAD, ENCODER, mixed)).toBe(`${LOAD}, or turn on memory.autoLoad.aux`);
    expect(notLoadedHint(LOAD, [{ role: 'diffusion' }, ...ENCODER], mixed)).toBe(
      `${LOAD}, or turn on memory.autoLoad.diffusion and memory.autoLoad.aux`,
    );
  });

  it('names the switch a part carries, not its role’s: a procedure’s diffusion loader is on the helper switch', () => {
    const diffusionOn = { diffusion: true, aux: false, llm: false };

    expect(notLoadedHint(LOAD, [{ role: 'diffusion', loadType: 'aux' }], diffusionOn)).toBe(
      `${LOAD}, or turn on memory.autoLoad.aux`,
    );
  });
});
