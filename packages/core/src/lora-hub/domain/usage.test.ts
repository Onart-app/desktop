import { describe, expect, it } from 'vitest';

import { loraUsageNotes } from './usage.ts';

describe('loraUsageNotes', () => {
  it.each([
    [
      'an English style card',
      'Darkbrush\n\nDark ink-wash style. Works best for portraits and landscapes; describe brush texture and paper grain.\n\nLicense: apache-2.0\n\nTrained for 3000 steps at rank 32 on 120 images.\n\nDownload the workflow for ComfyUI.',
      'Dark ink-wash style. Works best for portraits and landscapes; describe brush texture and paper grain.',
    ],
    [
      'a Chinese card',
      '# 水墨\n\n触发词：水墨风格\n\n推荐使用简短的提示词，描述画面主体即可。\n\n训练参数：rank 16，学习率 1e-4。\n\n下载地址见右侧。',
      '触发词：水墨风格 推荐使用简短的提示词，描述画面主体即可。',
    ],
    ['a licence-only card', 'License: MIT\n\nCreativeML Open RAIL license applies.', undefined],
    [
      'a training-only card',
      'Trained with 2000 steps, rank 64, batch size 4 on a custom dataset.\n\nLearning rate 1e-4, optimizer AdamW.',
      undefined,
    ],
    [
      'a numbers-only card',
      'Strength 0.8\n\ncfg 4, steps 30, sampler euler\n\n0.8 1.0 1.2',
      undefined,
    ],
    [
      'a table and a links-only card',
      '| Prompt | Image |\n| --- | --- |\n\nhttps://example.com/prompt-guide',
      undefined,
    ],
    ['no README at all', '', undefined],
  ])('reads %s', (_name, readme, notes) => {
    expect(loraUsageNotes(readme)).toBe(notes);
  });

  it('keeps card order, drops list marks and repeated lines', () => {
    const notes = loraUsageNotes(
      '- **Trigger**: lumen skin\n- Use soft light.\n- Use soft light.\n- Avoid heavy makeup.',
    );

    expect(notes).toBe('Trigger: lumen skin Use soft light. Avoid heavy makeup.');
  });

  it('cuts at a sentence under the cap, else at a word with an ellipsis', () => {
    const sentences = Array.from(
      { length: 30 },
      (_, i) => `Use style number ${String(i)} often.`,
    ).join(' ');
    const cut = loraUsageNotes(sentences, 100);

    expect(cut?.length).toBeLessThanOrEqual(100);
    expect(cut?.endsWith('often.')).toBe(true);

    const run = loraUsageNotes(`Use ${'word '.repeat(100)}`, 100);

    expect(run?.length).toBeLessThanOrEqual(101);
    expect(run?.endsWith('…')).toBe(true);
  });

  it('stops reading a long card once the cap is reached', () => {
    const lines = Array.from(
      { length: 500 },
      (_, i) => `Prompt tip ${String(i)}: use soft light.`,
    ).join('\n');

    expect(loraUsageNotes(lines)?.length).toBeLessThanOrEqual(600);
  });
});
