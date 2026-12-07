import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { checkOnFocus, createFreshPage, offerReload } from './fresh-page.ts';

/** A page built as `own`, a server that serves whatever `served.stamp` holds, a window whose focus the test moves. */
function pageWith(own: string | undefined, first: string | undefined) {
  const served = { stamp: first };
  const view = { seen: true };
  const offers: string[] = [];
  const page = createFreshPage({
    own,
    fetchStamp: () => Promise.resolve(served.stamp),
    seen: () => view.seen,
    offer: () => {
      offers.push(String(served.stamp));
    },
  });
  return { page, served, view, offers };
}

// a toast also enters the notifications store
beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(clearToasts);

describe('createFreshPage', () => {
  it('offers a build that differs from the page’s own, once per stamp', async () => {
    const { page, served, offers } = pageWith('a', 'b');
    await page.check();
    await page.check();
    expect(offers).toEqual(['b']);

    served.stamp = 'c';
    await page.check();
    expect(offers).toEqual(['b', 'c']);
  });

  it('says nothing while the served build is the page’s own', async () => {
    const { page, offers } = pageWith('a', 'a');
    await page.check();
    expect(offers).toEqual([]);
  });

  it('keeps the offer for when the user can see the page', async () => {
    const { page, view, offers } = pageWith('a', 'b');
    view.seen = false;
    await page.check();
    expect(offers).toEqual([]);
    view.seen = true;
    await page.check();
    expect(offers).toEqual(['b']);
  });

  it('does nothing without a stamp of its own (a dev server, a test)', async () => {
    const { page, offers } = pageWith(undefined, 'b');
    await page.check();
    expect(offers).toEqual([]);
  });

  it('offers nothing on a look that read nothing, and offers on the next that reads', async () => {
    const { page, served, offers } = pageWith('a', undefined);
    await page.check();
    expect(offers).toEqual([]);
    served.stamp = 'b';
    await page.check();
    expect(offers).toEqual(['b']);
  });
});

describe('offerReload', () => {
  it('shows one toast whose button reloads the page', () => {
    const reload = vi.fn();
    offerReload(reload);
    offerReload(reload);
    expect(toasts).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
    const [toast] = toasts;
    expect(toast?.action?.label).toBe(w().web.app.reload);
    toast?.action?.run();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('checkOnFocus', () => {
  it('checks when the window regains focus, until stopped', () => {
    const check = vi.fn(() => Promise.resolve());
    const stop = checkOnFocus(window, check);
    window.dispatchEvent(new Event('focus'));
    expect(check).toHaveBeenCalledTimes(1);
    stop();
    window.dispatchEvent(new Event('focus'));
    expect(check).toHaveBeenCalledTimes(1);
  });
});
