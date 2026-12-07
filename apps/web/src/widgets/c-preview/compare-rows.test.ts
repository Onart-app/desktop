import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameFixture, importedFixture } from '../../testing/fixtures.ts';
import { compareInfoRows, frameCompareRows } from './compare-rows.ts';

import type { InfoRow } from './frame-info.ts';

const row = (key: string, ...values: string[]): InfoRow => ({
  key,
  label: key.toUpperCase(),
  values,
  layout: 'inline',
  copy: values.join(' '),
});

describe('compareInfoRows', () => {
  it('marks a row whose value differs, and leaves an equal one', () => {
    const rows = compareInfoRows(
      [row('model', 'Qwen'), row('seed', '1')],
      [row('model', 'Qwen'), row('seed', '2')],
    );
    expect(rows.map((one) => [one.key, one.differs])).toEqual([
      ['model', false],
      ['seed', true],
    ]);
  });

  it('keeps A in its order, then the rows only B has; a row one lacks differs', () => {
    const rows = compareInfoRows(
      [row('model', 'Qwen'), row('seed', '1')],
      [row('size', '1 × 1'), row('seed', '1')],
    );
    expect(
      rows.map((one) => [one.key, one.a === undefined, one.b === undefined, one.differs]),
    ).toEqual([
      ['model', false, true, true],
      ['seed', false, false, false],
      ['size', true, false, true],
    ]);
    expect(rows[2]?.label).toBe('SIZE');
  });

  it('compares a row by what it says, split into parts or not', () => {
    const [one] = compareInfoRows([row('loras', 'a', '1')], [row('loras', 'a', '2')]);
    expect(one?.differs).toBe(true);
  });

  it('compares «Час» by who made the frame, never by when', () => {
    const [same] = compareInfoRows([row('turn', 'Лід', '18.10')], [row('turn', 'Лід', '19.10')]);
    const [other] = compareInfoRows([row('turn', 'Лід', '18.10')], [row('turn', 'Агент', '18.10')]);
    expect([same?.differs, other?.differs]).toEqual([false, true]);
  });
});

describe('frameCompareRows', () => {
  it('puts the prompt first and the negative only when there is one; an imported picture has neither', () => {
    const keys = (rows: InfoRow[]): string[] => rows.map((one) => one.key);
    const generated = frameFixture('frm_0000000001', { negative: '' });
    expect(keys(frameCompareRows(generated, {})).slice(0, 2)).toEqual(['prompt', 'model']);
    const negative = frameFixture('frm_0000000001', { negative: 'blur' });
    expect(keys(frameCompareRows(negative, {})).slice(0, 3)).toEqual([
      'prompt',
      'negative',
      'model',
    ]);
    const styled = frameFixture('frm_0000000001', { negative: '', style: 'watercolor' });
    expect(frameCompareRows(styled, {}).slice(0, 2)).toMatchObject([
      { key: 'prompt', values: ['a fox in snow'] },
      { key: 'style', label: w().web.widgets.cPreview.block.style, values: ['watercolor'] },
    ]);
    expect(keys(frameCompareRows(importedFixture('frm_0000000002'), {}))).toContain('size');
    expect(keys(frameCompareRows(importedFixture('frm_0000000002'), {}))).not.toContain('prompt');
  });
});
