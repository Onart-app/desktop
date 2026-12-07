import { describe, expect, it } from 'vitest';

import { promptLine } from '@onart/contracts';

describe('promptLine', () => {
  it('takes the first non-empty line with its whitespace collapsed', () => {
    expect(promptLine('\n   make   it\twarmer \nsecond line')).toBe('make it warmer');
  });

  it('is empty for a blank or missing text', () => {
    expect(promptLine(undefined)).toBe('');
    expect(promptLine(' \n  ')).toBe('');
  });

  it('keeps a line of exactly 60 characters', () => {
    expect(promptLine('x'.repeat(60))).toBe('x'.repeat(60));
  });

  it('cuts a longer line at a word boundary, with an ellipsis, within 60 characters', () => {
    const label = promptLine(
      'a quiet harbour at dusk with small wooden boats and a lighthouse far away',
    );
    expect(label).toBe('a quiet harbour at dusk with small wooden boats and a…');
    expect(label.length).toBeLessThanOrEqual(60);
  });

  it('cuts a long unbroken word where it stands', () => {
    const label = promptLine('y'.repeat(100));
    expect(label).toBe(`${'y'.repeat(59)}…`);
    expect(label).toHaveLength(60);
  });
});
