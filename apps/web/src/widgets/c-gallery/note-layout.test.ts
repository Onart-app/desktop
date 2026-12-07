import { describe, expect, it } from 'vitest';

import { isClamped, noteHeight, noteLines, NOTE_MAX_LINES, thumbsPerRow } from './note-layout.ts';

describe('noteLines', () => {
  it('counts a line break as a line, however short the text', () => {
    expect(noteLines('one', 600)).toBe(1);
    expect(noteLines('one\ntwo\n\nfour', 600)).toBe(4);
  });

  it('wraps a long line by the width, leaning to more lines', () => {
    const text = 'x'.repeat(300);
    // 300 chars × 1.08 over (400 - 4) / 8 = 49 chars a line
    expect(noteLines(text, 400)).toBe(7);
    expect(noteLines(text, 800)).toBeLessThan(noteLines(text, 400));
  });

  it('never divides by nothing in a tiny box', () => {
    expect(noteLines('abc', 0)).toBeGreaterThan(0);
  });
});

describe('isClamped', () => {
  it('is true past six lines only', () => {
    const six = Array.from({ length: NOTE_MAX_LINES }, () => 'l').join('\n');
    expect(isClamped(six, 600)).toBe(false);
    expect(isClamped(`${six}\nmore`, 600)).toBe(true);
  });
});

describe('thumbsPerRow', () => {
  it('fits 48 px squares eight px apart, at least one', () => {
    expect(thumbsPerRow(1000)).toBe(17);
    expect(thumbsPerRow(100)).toBe(1);
    expect(thumbsPerRow(0)).toBe(1);
  });
});

describe('noteHeight, under tiles', () => {
  it('adds the hairline and the gap under it when ruled', () => {
    const plain = noteHeight({ message: 'a', frames: 0 }, 600, false);
    expect(noteHeight({ message: 'a', frames: 0, ruled: true }, 600, false)).toBe(plain + 13);
  });
});

describe('noteHeight', () => {
  it('is the meta line and the lines of a short text', () => {
    // 16 meta + 4 gap + 2 lines × 20
    expect(noteHeight({ message: 'a\nb', frames: 0 }, 600, false)).toBe(60);
  });

  it('adds one row of thumbnails for a few frames', () => {
    // + 8 gap + 48
    expect(noteHeight({ message: 'a', frames: 3 }, 600, false)).toBe(16 + 4 + 20 + 8 + 48);
  });

  it('wraps thumbnails into rows eight px apart', () => {
    const per = thumbsPerRow(300);
    const rows = Math.ceil(50 / per);
    expect(noteHeight({ message: 'a', frames: 50 }, 300, false)).toBe(
      16 + 4 + 20 + 8 + rows * 48 + (rows - 1) * 8,
    );
  });

  it('stops at six lines and the «Ще» row while clamped, and grows with all the lines once opened', () => {
    const message = Array.from({ length: 10 }, () => 'l').join('\n');
    const closed = noteHeight({ message, frames: 0 }, 600, false);
    const open = noteHeight({ message, frames: 0 }, 600, true);
    expect(closed).toBe(16 + 4 + 6 * 20 + 4 + 20);
    expect(open).toBe(16 + 4 + 10 * 20 + 4 + 20);
  });
});
