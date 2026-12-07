import { describe, expect, it } from 'vitest';

import { applyPromptsPatch } from './prompt-profiles.ts';
import { promptProfileOf, promptSetOf } from './prompt-set.ts';
import { shippedTextOf } from './area-prompts.ts';

import type { PromptsSettings } from '@onart/contracts';

const WS = 'wsp_aaaaaaaaaa' as const;
const OTHER = 'wsp_bbbbbbbbbb' as const;
const MASCOT = 'prp_mmmmmmmmmm' as const;
const COPY = 'prp_cccccccccc' as const;

const PROMPTS: PromptsSettings = {
  profiles: {
    standard: { edit: 'Standard edit.' },
    [MASCOT]: { name: 'Mascot', create: 'Mascot.' },
  },
  assign: { [WS]: MASCOT, [OTHER]: MASCOT },
};

describe('a change of the profiles', () => {
  it('a new profile is a copy of the one in view, then the patch on top; rename keeps the id and the texts', () => {
    const made = applyPromptsPatch(PROMPTS, {
      profiles: { [COPY]: { copyOf: MASCOT, name: 'Mascot 2', areaFix: 'Fix it.' } },
    });
    expect(made?.profiles?.[COPY]).toEqual({
      name: 'Mascot 2',
      create: 'Mascot.',
      areaFix: 'Fix it.',
    });
    const renamed = applyPromptsPatch(made, { profiles: { [COPY]: { name: 'Fresh' } } });
    expect(renamed?.profiles?.[COPY]).toEqual({
      name: 'Fresh',
      create: 'Mascot.',
      areaFix: 'Fix it.',
    });
  });

  it('deleting a profile moves its workspaces to standard, and the undo patch brings both back', () => {
    const deleted = applyPromptsPatch(PROMPTS, { profiles: { [MASCOT]: null } });
    expect(deleted).toEqual({ profiles: { standard: { edit: 'Standard edit.' } } });
    expect(promptProfileOf(deleted, WS)).toBe('standard');
    const back = applyPromptsPatch(deleted, {
      profiles: { [MASCOT]: { name: 'Mascot', create: 'Mascot.' } },
      assign: { [WS]: MASCOT, [OTHER]: MASCOT },
    });
    expect(back).toEqual(PROMPTS);
    expect(promptSetOf(back, WS)).toEqual({ create: 'Mascot.' });
  });

  it('never deletes or renames standard, and never maps a workspace to a profile that is gone', () => {
    expect(() => applyPromptsPatch(PROMPTS, { profiles: { standard: null } })).toThrow();
    expect(() =>
      applyPromptsPatch(PROMPTS, { profiles: { standard: { name: 'Mine' } } }),
    ).toThrow();
    expect(() => applyPromptsPatch(PROMPTS, { assign: { [WS]: COPY } })).toThrow();
  });

  it('keeps departures only: a blank or shipped text, an on switch and a default route leave the file', () => {
    const patched = applyPromptsPatch(PROMPTS, {
      profiles: {
        standard: { edit: '', areaDetail: shippedTextOf('areaDetail'), routes: { detail: true } },
        [MASCOT]: { editPictures: false, routes: { edit: true } },
      },
      assign: { [OTHER]: 'standard' },
    });
    expect(patched).toEqual({
      profiles: {
        [MASCOT]: {
          name: 'Mascot',
          create: 'Mascot.',
          editPictures: false,
          routes: { edit: true },
        },
      },
      assign: { [WS]: MASCOT },
    });
  });
});
