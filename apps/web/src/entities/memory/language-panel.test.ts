import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemory } from '../../testing/fake-memory.ts';
import { enginePanelOf } from './engine-panel.ts';
import { languagePanelOf } from './language-panel.ts';

const BUILD = { version: 'b12327', word: null, mark: 'latest', hint: null } as const;

describe('the «Language» row of the memory window’s engines', () => {
  it('reads «llama.cpp b<build>» with the build’s mark and holds no start or stop button', () => {
    const panel = languagePanelOf(BUILD, { lost: false });
    expect(panel).toMatchObject({
      title: w().web.entities.memory.engines.language,
      facts: ['llama.cpp b12327'],
      mark: 'latest',
      button: null,
      bar: 'none',
    });
    expect(languagePanelOf({ ...BUILD, mark: 'update' }, { lost: false }).mark).toBe('update');
  });

  it('wears the same icon as the diffusion row', () => {
    const diffusion = enginePanelOf(fakeMemory({}), {
      pc: true,
      lost: false,
      calling: null,
      version: null,
    });
    expect(languagePanelOf(BUILD, { lost: false }).icon).toBe(diffusion.icon);
  });

  it('says the word of its state after the bare name while there is no build, and the studio’s silence as the name alone', () => {
    const none = { version: null, word: 'a word', mark: null, hint: null };
    expect(languagePanelOf(none, { lost: false }).facts).toEqual(['llama.cpp', 'a word']);
    expect(languagePanelOf({ ...none, version: 'b11620' }, { lost: false }).facts).toEqual([
      'llama.cpp b11620',
      'a word',
    ]);
    expect(languagePanelOf(null, { lost: false }).facts).toEqual(['llama.cpp']);
  });

  it('shows the lost backend tertiary, with no mark', () => {
    expect(languagePanelOf(BUILD, { lost: true })).toMatchObject({
      facts: [w().common.backendLost],
      tone: 'tertiary',
      mark: null,
    });
  });
});
