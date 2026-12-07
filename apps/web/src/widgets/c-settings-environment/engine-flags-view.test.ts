import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { flagsNote, flagsRefusal, flagWords } from './engine-flags-view.ts';

describe('flagWords', () => {
  it('splits the typed line on any blanks and drops the empty', () => {
    expect(flagWords('  --lowvram   --reserve-vram\t2 ')).toEqual([
      '--lowvram',
      '--reserve-vram',
      '2',
    ]);
    expect(flagWords('')).toEqual([]);
  });
});

describe('flagsRefusal', () => {
  it('words the studio’s typed reason with the flag, and falls back to «Не збережено»', () => {
    const refused = (reason: string, flag: string) => ({
      code: 'INVALID_INPUT',
      data: { reason, flag },
    });

    const words = w().web.widgets.cSettingsEnvironment.flags;
    expect(flagsRefusal(refused('managed', '--port'))).toBe(words.refusal.managed('--port'));
    expect(flagsRefusal(refused('studio', '--enable-dynamic-vram'))).toBe(
      words.refusal.studio('--enable-dynamic-vram'),
    );
    expect(flagsRefusal(refused('unknown', '--nope'))).toBe(words.refusal.unknown('--nope'));
    expect(flagsRefusal(refused('not-a-flag', '-h'))).toBe(words.refusal.notAFlag('-h'));
    expect(flagsRefusal(new Error('boom'))).toBe(words.notSaved);
  });
});

describe('flagsNote', () => {
  const quiet = { refusal: null, pending: false, dropped: [] };

  it('says one thing at a time: a refusal, then the engine on old flags, then the lost words', () => {
    expect(flagsNote(quiet)).toEqual({ kind: 'none' });
    expect(flagsNote({ refusal: 'x', pending: true, dropped: ['--a'] })).toEqual({
      kind: 'refusal',
      text: 'x',
    });
    expect(flagsNote({ ...quiet, pending: true, dropped: ['--a'] })).toMatchObject({
      kind: 'facts',
      text: w().web.widgets.cSettingsEnvironment.flags.waitingComfy,
    });
    expect(flagsNote({ ...quiet, dropped: ['--a', '--b'] })).toEqual({
      kind: 'facts',
      text: w().web.widgets.cSettingsEnvironment.flags.dropped('--a --b'),
    });
  });
});
