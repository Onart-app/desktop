import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { importToast } from './toast-text.ts';

const words = () => w().web.shared.lib.imageFiles;

describe('importToast', () => {
  it('names each refused file with its own reason, under what was added', () => {
    const { frameAdded } = w().web.features.frameImport;
    expect(
      importToast({
        added: 1,
        existing: 0,
        refused: [
          { name: 'a.txt', reason: 'format' },
          { name: 'b.png', reason: 'unreadable' },
        ],
      }),
    ).toEqual({
      text: [
        frameAdded,
        words().missNamed('a.txt', words().miss.format),
        words().missNamed('b.png', words().miss.unreadable),
      ].join('\n'),
      undo: true,
    });
  });

  it('says the reason of a lone refusal, with the file', () => {
    expect(
      importToast({ added: 0, existing: 0, refused: [{ name: 'c.png', reason: 'too-large' }] }),
    ).toEqual({
      text: words().missNamed('c.png', words().miss['too-large']),
      undo: false,
    });
    expect(
      importToast({ added: 0, existing: 0, refused: [{ name: 'd.png', reason: 'failed' }] })?.text,
    ).toBe(words().missNamed('d.png', w().common.couldNotLoad));
  });

  it('counts the files once there are too many to name', () => {
    const refused = ['a', 'b', 'c', 'd'].map((name) => ({
      name: `${name}.txt`,
      reason: 'format' as const,
    }));
    expect(importToast({ added: 0, existing: 0, refused })?.text).toBe(words().rejected(4));
  });

  it('has nothing to tell when no file came in', () => {
    expect(importToast({ added: 0, existing: 0, refused: [] })).toBeNull();
  });
});
