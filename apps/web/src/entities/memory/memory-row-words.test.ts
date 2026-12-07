import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { diffusion, encoder, helper, heldIn } from '../../testing/memory-parts.ts';
import { showSide } from '../../shared/lib/index.ts';
import { fitRow, lineOf, rowOf } from './memory-rows.ts';
import { nameOf } from './row-names.ts';

import type { MemoryPart } from '@onart/contracts';

describe('what a row shows of where its part is', () => {
  it('writes a part held in parts as its two weights, VRAM first, each with a tooltip of what and where', () => {
    const row = rowOf(heldIn(encoder, { place: 'split', vramMb: 11_264, ramMb: 4096 }));
    expect(row.split).toEqual([
      { text: '11,0GB', tip: w().web.entities.memory.row.inVram('11,0GB'), icon: 'gpu' },
      { text: '4,0GB', tip: w().web.entities.memory.row.inRam('4,0GB'), icon: 'memory-stick' },
    ]);
    expect(lineOf(row)).toBe('11,0GB | 4,0GB');
    // a part in one place has no parts, and no «не завантажена» beside its size
    expect(rowOf(heldIn(diffusion)).split).toEqual([]);
    expect(rowOf(diffusion).word).toBe('');
  });
});

describe('a failed row names its cause and its way out', () => {
  const failed = (error: { code: string; message: string }, over: Partial<MemoryPart> = {}) =>
    rowOf({ ...diffusion, state: 'failed', error, ...over });

  it.each([
    [
      'OOM',
      { code: 'ENGINE_FAILED', message: 'CUDA out of memory while the part loaded' },
      'мало памʼяті',
    ],
    [
      'CUDA',
      { code: 'ENGINE_FAILED', message: 'CUDA error: illegal memory access' },
      'помилка CUDA',
    ],
    ['files', { code: 'MODEL_FILES', message: 'file missing' }, 'немає файлів'],
    [
      'unconfirmed',
      { code: 'UNCONFIRMED', message: 'the engine did not confirm' },
      'без відповіді',
    ],
    ['anything else', { code: 'ENGINE_FAILED', message: 'boom' }, 'збій рушія'],
  ])('%s: the cause in words, never a vague «помилка»', (_, error, cause) => {
    const row = failed(error);
    expect(row.figures).toEqual([cause]);
    expect(row.tone).toBe('danger');
    expect(row.link).toEqual({ label: w().web.entities.memory.failure.models, section: 'models' });
    // line 2 stands whole in the window’s budget beside the settings button: nothing of it is dropped
    expect(fitRow(row, 42)).toEqual(row);
  });

  it.each([
    ['failed', 'збій'],
    ['CUDA out of memory', 'мало памʼяті'],
  ])('says the helper did not start (%s) and links its own settings part', (message, cause) => {
    const row = rowOf({ ...helper, state: 'failed', error: { code: 'LLM_FAILED', message } });
    expect([row.word, row.figures, row.link]).toEqual([
      w().web.entities.memory.row.helperFailed,
      [cause],
      { label: w().common.assistant, section: 'llm' },
    ]);
  });
});

describe('the other side’s part', () => {
  it('reads the other side’s name on a part it uses, and a withheld name as «Модель іншого боку», with the size shown as any part’s', () => {
    const used = heldIn({ ...diffusion, name: null, use: { kind: 'other' } });
    const { sideNames } = w().common;
    const working = w().web.entities.memory.working;
    showSide('normal');
    expect(lineOf(rowOf(used))).toBe(`6,7GB | ${sideNames.session}`);
    expect(rowOf(used).more.join(' ')).toContain(`${working} | ${sideNames.session}`);
    expect(nameOf({ ...diffusion, name: null })).toBe(w().common.otherSideModel);
    showSide('session');
    expect(lineOf(rowOf(used))).toBe(`6,7GB | ${sideNames.normal}`);
    expect(rowOf(used).more.join(' ')).toContain(`${working} | ${sideNames.normal}`);
    showSide('normal');
  });
});
