import { HISTORY_DEPTH } from '@onart/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { useActStore } from '../shared/lib/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { useNetworkHarness } from './network-harness.ts';
import { find, onPage, openApp, settingsReady } from './settings-harness.ts';

import type { SettingsSetInput } from '@onart/contracts';

useNetworkHarness();
afterEach(() => {
  vi.useRealTimers();
});

/** A fake studio whose `settings.set` keeps the history patch, applies it and sends `settings.changed`. */
function depthStudio() {
  const base = fakeSettingsStudio();
  base.settings = { ...base.settings, history: { depth: HISTORY_DEPTH.default } };
  const feed = base.gallery.studio;
  const sets: SettingsSetInput[] = [];
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    settings: {
      ...client.settings,
      set: (input: SettingsSetInput) => {
        sets.push(structuredClone(input));
        base.settings = {
          ...base.settings,
          history: { depth: input.history?.depth ?? HISTORY_DEPTH.default },
        };
        feed.emit({
          id: 1400 + sets.length,
          type: 'settings.changed',
          at: '2026-11-04T10:00:00.000Z',
          data: structuredClone(base.settings),
        });
        return Promise.resolve(structuredClone(base.settings));
      },
    },
  } as unknown as typeof feed.client;
  return { base, sets };
}

describe('«Дій в історії» in «Застосунок»', () => {
  it('sends one settings.set 300 ms after the last move, records no row, and the journal follows the setting', async () => {
    const { base, sets } = depthStudio();
    await openApp('/settings/app', base);
    await settingsReady();
    await until(() => {
      expect(find('[data-testid="history-depth"]')).not.toBeNull();
    });
    const acts = useActStore();
    for (let i = 0; i < HISTORY_DEPTH.default + 3; i += 1) {
      acts.record({ mark: 'setting', label: String(i), undo: vi.fn(), redo: vi.fn() });
    }
    expect(acts.rows).toHaveLength(HISTORY_DEPTH.default);
    await acts.flipLatest('undo');
    const before = acts.rows.map((row) => `${row.label}:${row.state}`);
    expect(before.at(-1)).toBe(`${String(HISTORY_DEPTH.default + 2)}:undone`);

    vi.useFakeTimers();
    const slider = onPage('[data-testid="history-depth"]');
    for (let move = 0; move < 2; move += 1) {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
      );
      await nextTick();
    }
    expect(sets).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    vi.useRealTimers();
    expect(sets).toEqual([{ history: { depth: HISTORY_DEPTH.default + 2 } }]);
    // the depth is a setting of the journal itself: no row, and the grey row stays
    expect(acts.rows.map((row) => `${row.label}:${row.state}`)).toEqual(before);
    // the journal now keeps 22 rows (the settings reached it)
    await until(() => {
      acts.record({ mark: 'setting', label: 'ще', undo: vi.fn(), redo: vi.fn() });
      expect(acts.rows.length).toBeGreaterThan(HISTORY_DEPTH.default);
    });
    for (let i = 0; i < 5; i += 1) {
      acts.record({ mark: 'setting', label: `ще ${String(i)}`, undo: vi.fn(), redo: vi.fn() });
    }
    expect(acts.rows).toHaveLength(HISTORY_DEPTH.default + 2);
  });
});
