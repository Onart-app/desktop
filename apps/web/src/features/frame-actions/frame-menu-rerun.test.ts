import { describe, expect, it } from 'vitest';

import { frameMenuEntries, requestlessAction } from './frame-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';

const values = (entries: MenuEntry[]): string[] =>
  entries.flatMap((entry) => (typeof entry !== 'string' && 'value' in entry ? [entry.value] : []));

const rows = (count: number, options: { withRequest?: number } = {}): MenuEntry[] =>
  frameMenuEntries(count, { allLiked: false, allDisliked: false, ...options });

describe('«Згенерувати ще раз»', () => {
  it('is left out when no selected frame has a request (withRequest 0)', () => {
    expect(values(rows(3, { withRequest: 0 }))).not.toContain('variants');
    expect(values(rows(1, { withRequest: 0 }))).not.toContain('variants');
    expect(requestlessAction('variants')).toBeNull();
  });
});
