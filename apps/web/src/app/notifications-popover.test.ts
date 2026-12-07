import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { notify, useNotificationStore } from '../shared/lib/index.ts';
import { clearToasts, showToast } from '../shared/ui/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  useNotificationStore().clear();
  localStorage.clear();
});

/** The queue scene mounted on its open project, the bell drawn. */
async function open() {
  const scene = makeQueueScene();
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="notifications-trigger"]')).not.toBeNull();
  });
  return one;
}

const rows = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-history-row]'),
];
const texts = (): string[] => rows().map((row) => row.textContent.trim());
/** The state of the bell's dot, or undefined while none is drawn. */
const dot = (root: HTMLElement): string | undefined =>
  root.querySelector<HTMLElement>('[data-testid="notifications"] [data-testid="bar-dot"]')?.dataset
    .state;

describe('the notifications icon and its list', () => {
  it('writes no row for a toast, and one for a toast of a failed call', async () => {
    const one = await open();
    showToast({ text: 'Скопійовано' });
    showToast({
      mark: 'setting',
      text: 'Кадр у кошику',
      undo: () => undefined,
      redo: () => undefined,
    });
    showToast({ text: 'Підказка', action: { label: 'Показати', run: () => undefined } });
    expect(useNotificationStore().rows).toEqual([]);
    expect(dot(one.root)).toBeUndefined();
    showToast({ text: 'Not saved', failed: true });
    await until(() => {
      expect(dot(one.root)).toBe('failed');
    });
    expect(useNotificationStore().rows.map((row) => [row.text, row.tone])).toEqual([
      ['Not saved', 'failed'],
    ]);
  });

  it('lights white for news and goes out when the list is opened; red stays after it is opened', async () => {
    const one = await open();
    notify({ text: 'Рушій встановлено', tone: 'notice' });
    await until(() => {
      expect(dot(one.root)).toBe('news');
    });
    click(need(one.root, '[data-testid="notifications-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(1);
      expect(dot(one.root)).toBeUndefined();
    });
    notify({ text: 'Перенесення не вдалося', tone: 'failed' });
    await until(() => {
      expect(rows()).toHaveLength(2);
      expect(dot(one.root)).toBe('failed');
    });
    // the failed row is deleted, and with it the red
    click(need(rows()[0] ?? document.body, '[data-history-flip]'));
    await until(() => {
      expect(dot(one.root)).toBeUndefined();
    });
  });

  it('runs the action of a row when its words are pressed', async () => {
    const one = await open();
    const run = vi.fn();
    notify({ text: 'Є нова версія інтерфейсу', tone: 'notice', action: run });
    click(need(one.root, '[data-testid="notifications-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(1);
    });
    click(need(rows()[0] ?? document.body, '[data-history-main]'));
    expect(run).toHaveBeenCalledOnce();
  });

  it('removes one row by its × and every row by «Очистити»', async () => {
    const one = await open();
    notify({ text: 'First', tone: 'notice' });
    notify({ text: 'Second', tone: 'failed' });
    notify({ text: 'Third', tone: 'notice' });
    click(need(one.root, '[data-testid="notifications-trigger"]'));
    await until(() => {
      expect(rows()).toHaveLength(3);
    });
    const second = rows()[1];
    click(need(second ?? document.body, '[data-history-flip]'));
    await until(() => {
      expect(texts().map((text) => text.slice(0, 5))).toEqual(['Third', 'First']);
    });
    click(need(document.body, '[data-testid="notifications-clear"]'));
    await until(() => {
      expect(rows()).toHaveLength(0);
      expect(document.body.querySelector('[data-testid="notifications-empty"]')).not.toBeNull();
    });
  });
});
