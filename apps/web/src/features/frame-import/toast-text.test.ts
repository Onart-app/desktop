import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { importToast } from './toast-text.ts';

describe('importToast', () => {
  it('counts the refused ones beside the added', () => {
    const { framesAddedRefused } = w().web.features.frameImport;
    expect(importToast({ added: 2, existing: 0, refused: ['format'] })).toEqual({
      text: framesAddedRefused(2, 1),
      undo: true,
    });
    expect(importToast({ added: 1, existing: 0, refused: ['format', 'too-large'] })?.text).toBe(
      framesAddedRefused(1, 2),
    );
  });

  it('names the reason when every refusal has the same one', () => {
    const miss = w().web.shared.lib.imageFiles.miss;
    expect(importToast({ added: 0, existing: 0, refused: ['format'] })).toEqual({
      text: miss.format,
      undo: false,
    });
    expect(importToast({ added: 0, existing: 0, refused: ['too-large', 'too-large'] })?.text).toBe(
      miss['too-large'],
    );
    expect(importToast({ added: 0, existing: 0, refused: ['unreadable'] })?.text).toBe(
      miss.unreadable,
    );
    expect(importToast({ added: 0, existing: 0, refused: ['failed'] })?.text).toBe(
      w().common.couldNotLoad,
    );
  });

  it('has nothing to tell when no file came in', () => {
    expect(importToast({ added: 0, existing: 0, refused: [] })).toBeNull();
  });
});
