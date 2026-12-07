import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  NOTIFICATIONS_DEPTH,
  notificationDot,
  useNotificationStore,
} from './notification-store.ts';
import { showSide } from './side.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  showSide('normal');
});

describe('the notifications store', () => {
  it('adds a count to the same words and tone in a row and a row to anything else', () => {
    const store = useNotificationStore();
    store.notify({ text: 'a', tone: 'notice' }, 1000);
    store.notify({ text: 'a', tone: 'notice' }, 2000);
    store.notify({ text: 'a', tone: 'failed' }, 3000);
    store.notify({ text: 'b', tone: 'notice' }, 4000);
    expect(store.rows.map((row) => [row.text, row.tone, row.count, row.at])).toEqual([
      ['a', 'notice', 2, 2000],
      ['a', 'failed', 1, 3000],
      ['b', 'notice', 1, 4000],
    ]);
  });

  it('removes one row, or every row', () => {
    const store = useNotificationStore();
    store.notify({ text: 'a', tone: 'notice' });
    store.notify({ text: 'b', tone: 'failed' });
    store.remove(store.rows[0]?.id ?? '');
    expect(store.rows.map((row) => row.text)).toEqual(['b']);
    store.clear();
    expect(store.rows).toEqual([]);
  });

  it('drops the oldest past its bound', () => {
    const store = useNotificationStore();
    for (let i = 0; i <= NOTIFICATIONS_DEPTH; i += 1) {
      store.notify({ text: `n${String(i)}`, tone: 'notice' });
    }
    expect(store.rows).toHaveLength(NOTIFICATIONS_DEPTH);
    expect(store.rows[0]?.text).toBe('n1');
  });
});

describe('the bell dot', () => {
  it('is none with no row, white for an unread notice, red while a failed row stands', () => {
    const store = useNotificationStore();
    expect(notificationDot(store.rows)).toBeNull();
    store.notify({ text: 'Рушій встановлено', tone: 'notice' });
    expect(notificationDot(store.rows)).toBe('news');
    store.notify({ text: 'Перенесення не вдалося', tone: 'failed' });
    expect(notificationDot(store.rows)).toBe('failed');
  });

  it('is cleared of the news by reading, never of a failure; deleting the failure clears it', () => {
    const store = useNotificationStore();
    store.notify({ text: 'Моделі завантажено', tone: 'notice' });
    store.notify({ text: 'Збій', tone: 'failed' });
    store.read();
    expect(notificationDot(store.rows)).toBe('failed');
    store.remove(store.rows.find((row) => row.tone === 'failed')?.id ?? '');
    // the notice was read: nothing is white any more
    expect(notificationDot(store.rows)).toBeNull();
    // news that comes after the reading is white again
    store.notify({ text: 'Галерею перенесено', tone: 'notice' });
    expect(notificationDot(store.rows)).toBe('news');
    store.read();
    expect(notificationDot(store.rows)).toBeNull();
  });
});

describe('the notifications of the two sides', () => {
  it('lists the shown side’s rows and counts the other’s without a word; the session’s go at its end', () => {
    const store = useNotificationStore();
    store.notify({ text: 'plain', tone: 'failed' });
    store.notify({ text: 'secret prompt failed', tone: 'failed', side: 'session' });
    store.notify({ text: 'another one', tone: 'notice', side: 'session' });
    expect(store.rows.map((row) => row.text)).toEqual(['plain']);
    expect(store.otherCount).toBe(2);

    showSide('session');
    expect(store.rows.map((row) => row.text)).toEqual(['secret prompt failed', 'another one']);
    expect(store.otherCount).toBe(1);
    store.clear();
    expect(store.rows).toEqual([]);
    showSide('normal');
    expect(store.rows).toHaveLength(1);

    store.notify({ text: 'late', tone: 'failed', side: 'session' });
    store.dropSession();
    expect(store.otherCount).toBe(0);
    expect(store.rows.map((row) => row.text)).toEqual(['plain']);
  });

  it('writes a row of a toast on the side shown when it was said', () => {
    const store = useNotificationStore();
    showSide('session');
    store.notify({ text: 'in the session', tone: 'failed' });
    showSide('normal');
    expect(store.rows).toEqual([]);
    expect(store.otherCount).toBe(1);
  });
});
