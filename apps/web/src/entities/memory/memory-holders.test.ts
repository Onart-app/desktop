import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { firstAndMore, ringLinesOf, othersLineOf } from './memory-holders.ts';

const words = () => w().web.entities.memory.holders;

describe('ringLinesOf (a ring’s tooltip)', () => {
  it('says Onart and the other programs, and names who holds the VRAM when the status does', () => {
    expect(ringLinesOf(2048, 4096)).toEqual([words().ours('2,0GB'), words().others('4,0GB')]);

    const holders = [
      { who: 'others' as const, mb: 4096, names: ['chrome.exe', 'blender.exe', 'chrome.exe'] },
      { who: 'llm' as const, mb: 1024, names: ['Gemma'] },
      { who: 'ours' as const, mb: 1024, names: ['Qwen'] },
    ];
    expect(ringLinesOf(2048, 4096, holders)).toEqual([
      words().ours('2,0GB'),
      words().ofThemLlm('1,0GB'),
      words().othersNamed('4,0GB', words().andMore('chrome.exe', 1)),
    ]);
  });
});

describe('ringLinesOf with the RAM’s models inside', () => {
  it('tells the models’ share inside Onart’s figure, and names the programs that hold the rest', () => {
    const holders = [
      { who: 'ours' as const, mb: 3174, names: ['node.exe'] },
      { who: 'others' as const, mb: 30_925, names: ['chrome.exe', 'chrome.exe', 'Code.exe'] },
    ];
    expect(ringLinesOf(3174, 30_925, holders, { modelsMb: 2458 })).toEqual([
      words().ours('3,1GB'),
      words().ofThemModels('2,4GB'),
      words().othersNamed('30,2GB', words().andMore('chrome.exe', 1)),
    ]);
    // no model held: no line of them
    expect(ringLinesOf(3174, 30_925, holders, { modelsMb: 0 })).not.toContain(
      words().ofThemModels('0MB'),
    );
    expect(ringLinesOf(3174, 30_925, holders, { modelsMb: 0 })).toHaveLength(2);
  });
});

describe('firstAndMore', () => {
  it('names the first process and counts the rest, once each', () => {
    expect(firstAndMore([])).toBeNull();
    expect(firstAndMore(['a.exe', 'a.exe'])).toBe('a.exe');
    expect(firstAndMore(['a.exe', 'b.exe', 'c.exe'])).toBe(words().andMore('a.exe', 2));
  });
});

describe('others line', () => {
  it('is the ring’s last line, with the programs named when the status names them', () => {
    expect(othersLineOf(24_000)).toBe(words().others('23,4GB'));
    expect(othersLineOf(24_000, [{ who: 'others', mb: 24_000, names: ['llama-server.exe'] }])).toBe(
      words().othersNamed('23,4GB', 'llama-server.exe'),
    );
  });
});
