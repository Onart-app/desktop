import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { endDecision, endQuestion, folderLeftOfRefusal, unsavedOfRefusal } from './anonymous.ts';

describe('the end of the anonymous session', () => {
  it('asks once with the count when frames are not kept, ends at once when none are, does nothing with no session, and reads a refusal', () => {
    expect(endDecision({ active: true, unsaved: 3 })).toEqual({ kind: 'ask', unsaved: 3 });
    const { plural } = w().web.shared.lib;
    const { endQuestion: words } = w().web.entities.workspace.anonymous;
    expect(endQuestion(3)).toBe(words(3, plural.image(3)));
    expect(endQuestion(12)).toBe(words(12, plural.image(12)));
    // «усі» needs several: a single picture is named plainly
    expect(endQuestion(1)).toBe(words(1, plural.image(1)));
    expect(endDecision({ active: true, unsaved: 0 })).toEqual({ kind: 'end' });
    expect(endDecision({ active: false, unsaved: 0 })).toEqual({ kind: 'none' });
    // a refused end names the count of frames not kept; any other failure names none
    expect(unsavedOfRefusal({ data: { reason: 'unsaved', unsaved: 4 } })).toBe(4);
    expect(unsavedOfRefusal(new Error('down'))).toBeNull();
  });

  it('tells an end that left only the folder from one that failed', () => {
    expect(folderLeftOfRefusal({ data: { reason: 'folder' } })).toBe(true);
    expect(unsavedOfRefusal({ data: { reason: 'folder' } })).toBeNull();
    expect(folderLeftOfRefusal({ data: { reason: 'unsaved', unsaved: 2 } })).toBe(false);
    expect(folderLeftOfRefusal(new Error('down'))).toBe(false);
  });
});
