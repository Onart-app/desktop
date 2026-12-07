import { STANDARD_PROMPT_PROFILE } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  canReset,
  copyName,
  deletePatch,
  draftAction,
  profileEntries,
  promptsInverse,
  routePatch,
  routeOn,
  sentenceOf,
  textKeyOf,
  textPatch,
  createPatch,
} from './prompts-view.ts';

import type { PromptProfileId } from '@onart/contracts';
import type { MenuItem } from '../../shared/ui/index.ts';

const SHIPPED = { text: 'shipped', source: 'shipped' } as const;
const OWN = { text: 'mine', source: 'departure' } as const;
const MASCOT = 'prp_0000000001' as PromptProfileId;
const WORKSPACE = 'wsp_0000000001' as const;

describe('draftAction', () => {
  it('sends the new text, nothing for the same text', () => {
    expect(draftAction('new text', SHIPPED)).toEqual({ kind: 'set', text: 'new text' });
    expect(draftAction(' shipped\r\n', SHIPPED)).toEqual({ kind: 'none' });
  });

  it('treats a blank text as a reset, since a blank text is no text', () => {
    expect(draftAction('  \n ', OWN)).toEqual({ kind: 'reset' });
    expect(draftAction('', SHIPPED)).toEqual({ kind: 'reset' });
  });

  it('offers the reset only while the text is a departure of its profile', () => {
    expect([canReset(SHIPPED), canReset(OWN), canReset(undefined)]).toEqual([false, true, false]);
  });
});

describe('the area kinds', () => {
  it('shows the ready text while the kind’s switch is off and the assistant’s instruction while it is on', () => {
    const off = routeOn('remove', undefined);
    const on = routeOn('detail', undefined);
    expect([off, on]).toEqual([false, true]);
    expect([
      textKeyOf('remove', off),
      textKeyOf('detail', on),
      textKeyOf('create', undefined),
    ]).toEqual(['areaRemove', 'detail', 'create']);
  });

  it('says that no assistant is set up only where the assistant would write', () => {
    const note = w().web.widgets.cSettingsPrompts.noAssistant;
    expect(sentenceOf('create', undefined, false).endsWith(note)).toBe(true);
    expect(sentenceOf('fix', false, false).endsWith(note)).toBe(false);
    expect(sentenceOf('fix', true, true).endsWith(note)).toBe(false);
  });
});

describe('the profile menu', () => {
  const rows = (current: PromptProfileId) =>
    profileEntries({ [MASCOT]: { name: 'Mascot' } }, current, true).filter(
      (entry): entry is MenuItem => entry !== 'sep',
    );

  it('dims renaming and deleting on «Стандартний» only', () => {
    const dimmed = (current: PromptProfileId) =>
      rows(current)
        .filter((row) => row.disabled === true)
        .map((row) => row.value);
    expect(dimmed(STANDARD_PROMPT_PROFILE)).toHaveLength(2);
    expect(dimmed(MASCOT)).toEqual([]);
  });

  it('lists the profiles alone, without acts, for a device that cannot change them', () => {
    expect(profileEntries({ [MASCOT]: { name: 'Mascot' } }, MASCOT, false)).toHaveLength(2);
  });
});

describe('copyName', () => {
  it('numbers a copy from 2 and skips the numbers taken', () => {
    expect(copyName('Mascot', ['Mascot'])).toBe('Mascot 2');
    expect(copyName('Mascot', ['Mascot 2', 'Mascot 3'])).toBe('Mascot 4');
  });
});

describe('promptsInverse', () => {
  const held = {
    prompts: {
      profiles: { [MASCOT]: { name: 'Mascot', create: 'mine', routes: { edit: true } } },
      assign: { [WORKSPACE]: MASCOT },
    },
  };

  it('rolls a profile made by the patch back by removing it whole', () => {
    const made = createPatch(MASCOT, 'Mascot 2', undefined);
    expect(promptsInverse({ prompts: {} }, made)).toEqual({
      prompts: { profiles: { [MASCOT]: null } },
    });
  });

  it('rolls a delete back with the profile as it was and its workspaces on it', () => {
    expect(promptsInverse(held, deletePatch(MASCOT, [WORKSPACE]))).toEqual({
      prompts: {
        profiles: { [MASCOT]: held.prompts.profiles[MASCOT] },
        assign: { [WORKSPACE]: MASCOT },
      },
    });
  });

  it('puts back the old text, an absent text as none, and an absent route as its default', () => {
    expect(promptsInverse(held, textPatch(MASCOT, 'create', 'new'))).toEqual({
      prompts: { profiles: { [MASCOT]: { create: 'mine' } } },
    });
    expect(promptsInverse(held, textPatch(MASCOT, 'edit', 'new'))).toEqual({
      prompts: { profiles: { [MASCOT]: { edit: '' } } },
    });
    expect(promptsInverse(held, routePatch(MASCOT, 'detail', false))).toEqual({
      prompts: { profiles: { [MASCOT]: { routes: { detail: true } } } },
    });
  });
});
