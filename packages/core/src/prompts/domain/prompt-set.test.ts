import { describe, expect, it } from 'vitest';

import {
  promptProfileOf,
  promptRoutesOf,
  promptSeesPictures,
  promptSetOf,
  promptTextsInForce,
} from './prompt-set.ts';
import { shippedPromptText } from './system-prompt.ts';

import type { PromptsSettings } from '@onart/contracts';

const WS = 'wsp_aaaaaaaaaa' as const;
const OTHER = 'wsp_bbbbbbbbbb' as const;
const MASCOT = 'prp_mmmmmmmmmm' as const;

const PROMPTS: PromptsSettings = {
  profiles: {
    standard: { create: 'Standard create.' },
    [MASCOT]: {
      name: 'Mascot',
      create: 'Mascot create.',
      areaFix: 'Mascot fix.',
      editPictures: false,
      routes: { edit: true, detail: false },
    },
  },
  assign: { [WS]: MASCOT, anonymous: 'prp_zzzzzzzzzz' },
};

describe('the profile a call takes', () => {
  it('a project in a workspace on a profile reads that profile, any other call reads standard', () => {
    expect(promptProfileOf(PROMPTS, WS)).toBe(MASCOT);
    expect(promptSetOf(PROMPTS, WS)).toEqual({ create: 'Mascot create.', areaFix: 'Mascot fix.' });
    expect(promptSetOf(PROMPTS, OTHER)).toEqual({ create: 'Standard create.' });
    expect(promptSetOf(PROMPTS)).toEqual({ create: 'Standard create.' });
    expect(promptSetOf(undefined, WS)).toEqual({});
  });

  it('a mapping to a profile the file no longer holds falls back to standard', () => {
    expect(promptProfileOf(PROMPTS, 'anonymous')).toBe('standard');
  });

  it('the picture switch and the routes are the profile`s own', () => {
    expect(promptSeesPictures(PROMPTS, 'edit', WS)).toBe(false);
    expect(promptSeesPictures(PROMPTS, 'edit', OTHER)).toBe(true);
    expect(promptSeesPictures(PROMPTS, 'area', WS)).toBe(true);
    expect(promptRoutesOf(PROMPTS, WS)).toEqual({ remove: false, edit: true, detail: false });
    expect(promptRoutesOf(PROMPTS)).toEqual({ remove: false, edit: false, detail: true });
  });
});

describe('the texts in force', () => {
  it('say where each text comes from, for the profile asked, else the workspace`s, else standard', () => {
    const asked = promptTextsInForce(PROMPTS, { profile: MASCOT });
    expect(asked.profile).toBe(MASCOT);
    expect(asked.texts.create).toEqual({ text: 'Mascot create.', source: 'departure' });
    expect(asked.texts.edit).toEqual({ text: shippedPromptText('edit'), source: 'shipped' });
    expect(asked.usedBy).toEqual([WS]);
    expect(promptTextsInForce(PROMPTS, { workspace: WS }).profile).toBe(MASCOT);
    expect(promptTextsInForce(PROMPTS).texts.create.text).toBe('Standard create.');
  });

  it('shows the remove mode and the area texts as texts of the profile', () => {
    const texts = promptTextsInForce(undefined).texts;
    expect(texts.remove).toEqual({ text: shippedPromptText('remove'), source: 'shipped' });
    expect(promptTextsInForce(PROMPTS, { profile: MASCOT }).texts.areaFix).toEqual({
      text: 'Mascot fix.',
      source: 'departure',
    });
  });

  it('refuses a profile the file does not hold', () => {
    expect(() => promptTextsInForce(PROMPTS, { profile: 'prp_qqqqqqqqqq' })).toThrow();
  });
});
