import { describe, expect, it } from 'vitest';

import { LLAMA_HELP } from '../testing.ts';
import { refuseEngineFlags, usableEngineFlags } from '../comfy/engine-flags.ts';
import { LLAMA_FLAG_RULES, parseLlamaHelp } from './llama-flags.ts';

// `llama-server --help` of build b12327, recorded from the pinned zips: the names the parser takes are read from the text
const KNOWN = parseLlamaHelp(LLAMA_HELP);

const refused = (...words: string[]) => refuseEngineFlags(words, KNOWN, LLAMA_FLAG_RULES);

describe('the helper’s start flags against llama-server’s own help', () => {
  it('reads every option with its aliases and how many values follow it', () => {
    expect(KNOWN?.flags.get('--threads')?.aliases).toEqual(['-t', '--threads']);
    expect(KNOWN?.flags.get('-fa')).toMatchObject({ min: 0, max: 1 }); // `[on|off|auto]`: the value may be left out
    expect(KNOWN?.flags.get('--no-kv-offload')).toMatchObject({ min: 0, max: 0 });
    expect(KNOWN?.flags.get('--tensor-split')).toMatchObject({ min: 1, max: 1 });
    expect(KNOWN?.flags.get('--override-tensor')).toMatchObject({ min: 1, max: 1 }); // `<tensor name pattern>=<buffer type>,...` is one value
  });

  it('keeps a flag it lists, by its short or long name, and a number that starts with a dash', () => {
    expect(refused('--flash-attn', 'on', '-t', '8', '--swa-full')).toBeUndefined();
    expect(refused('--temp', '-1')).toBeUndefined();
  });

  it('refuses a name it does not list, with that name, and an abbreviation (it takes whole names only)', () => {
    expect(refused('--no-such-flag')).toEqual({ flag: '--no-such-flag', reason: 'unknown' });
    expect(refused('--flash')).toEqual({ flag: '--flash', reason: 'unknown' });
  });

  it('refuses the studio’s own words under every alias the help prints, and the words that end the server', () => {
    for (const word of [
      '--port',
      '-ngl',
      '--gpu-layers',
      '--n-gpu-layers',
      '-c',
      '--ctx-size',
      '--model',
      '-hf',
      '-hfd',
      '-mmu',
      '--help',
    ]) {
      expect(refused(word, '1')).toEqual({ flag: word, reason: 'studio' });
    }
  });

  it('refuses a value the option does not take', () => {
    expect(refused('--swa-full', 'yes')).toEqual({ flag: '--swa-full', reason: 'bad-value' });
  });

  it('leaves out of a start the stored words the installed server no longer takes, with their values', () => {
    expect(
      usableEngineFlags(['--flash-attn', 'on', '--gone', '3'], KNOWN, LLAMA_FLAG_RULES),
    ).toEqual({
      kept: ['--flash-attn', 'on'],
      dropped: ['--gone'],
    });
  });
});
