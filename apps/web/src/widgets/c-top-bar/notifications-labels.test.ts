import { describe, expect, it } from 'vitest';

import { notificationsView } from './notifications-labels.ts';

import type { Notification } from '../../shared/lib/index.ts';

const at = new Date(2026, 9, 17, 14, 2).getTime();
const row = (over: Partial<Notification>): Notification => ({
  id: 'note-1',
  text: 'Saved',
  tone: 'notice',
  at,
  count: 1,
  unread: false,
  side: 'normal',
  ...over,
});

describe('the notifications list', () => {
  it('is empty with no notification', () => {
    expect(notificationsView([])).toEqual({ empty: true, rows: [] });
  });

  it('lists the newest first, each with its words, its clock and its count', () => {
    const view = notificationsView([row({}), row({ id: 'note-2', text: 'Saved 4', count: 3 })]);
    expect(view.empty).toBe(false);
    expect(view.rows.map((one) => [one.key, one.text, one.count, one.time])).toEqual([
      ['note-2', 'Saved 4', 3, '14:02'],
      ['note-1', 'Saved', 1, '14:02'],
    ]);
  });
});
