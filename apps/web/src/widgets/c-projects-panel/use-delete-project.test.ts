import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { deleteQuestion } from './use-delete-project.ts';

describe('deleteQuestion', () => {
  const words = w().web.widgets.cProjectsPanel.deleteCollection;
  const plural = w().web.shared.lib.plural;
  // a no-break space keeps the number with its noun
  const counted = (count: number, noun: string): string =>
    [String(count), noun].join(String.fromCharCode(160));

  it('names the collection alone when it holds nothing, and says «з усім, що в ній» when the counts failed to load', () => {
    expect(deleteQuestion('Banner', { frames: 0, refs: 0, texts: 0 })).toBe(words.empty('Banner'));
    expect(deleteQuestion('Banner', null)).toBe(words.unknown('Banner'));
  });

  it('lists what it holds, leaving out what is zero', () => {
    expect(deleteQuestion('Banner', { frames: 1, refs: 0, texts: 0 })).toBe(
      words.withCounts('Banner', counted(1, plural.frame(1))),
    );
    expect(deleteQuestion('Banner', { frames: 14, refs: 2, texts: 3 })).toBe(
      words.withCounts(
        'Banner',
        [
          counted(14, plural.frame(14)),
          counted(2, plural.reference(2)),
          counted(3, plural.savedText(3)),
        ].join(', '),
      ),
    );
  });
});
