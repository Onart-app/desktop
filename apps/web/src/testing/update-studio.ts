import { fakeSettingsStudio } from './settings-studio.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { SettingsStudio } from './settings-studio.ts';
import type { UpdateStatus } from '@onart/contracts';

/** A studio that answers `update.status` and `update.apply`, for tests of the update notice. */
export interface UpdateStudio extends SettingsStudio {
  /** How many times `update.apply` was pressed. */
  applies: () => number;
  /** The studio's update state changes: it answers `next` from now on and sends `update.status`. */
  announce: (next: UpdateStatus) => void;
}

/** An `update.status` with a newer release whose notes are `notes`. */
export const statusWith = (version: string, notes: string): UpdateStatus => ({
  running: '0.1.0',
  repo: 'Onart-app/desktop',
  checking: false,
  checkedAt: '2026-10-17T10:00:00.000Z',
  available: {
    version,
    notes,
    publishedAt: '2026-10-17T09:00:00.000Z',
    installer: { name: `Onart-Setup-${version}.exe`, url: 'https://example.com/a.exe', bytes: 1 },
    hash: { name: `Onart-Setup-${version}.exe.sha256`, url: 'https://example.com/a.sha', bytes: 1 },
  },
  problem: null,
  act: { state: 'idle' },
});

/** A settings studio whose update state is `first`; `announce` moves it on, as the studio's events do. */
export function fakeUpdateStudio(first: UpdateStatus): UpdateStudio {
  const base = fakeSettingsStudio();
  const feed = base.gallery.studio;
  let current = first;
  let pressed = 0;
  let eventId = 700;
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  feed.client = {
    ...client,
    update: {
      ...client.update,
      status: () => Promise.resolve(current),
      apply: () => {
        pressed += 1;
        return Promise.resolve(current);
      },
    },
  } as unknown as StudioClient;
  return {
    ...base,
    applies: () => pressed,
    announce: (next) => {
      current = next;
      eventId += 1;
      feed.emit({ id: eventId, type: 'update.status', at: '2026-10-17T10:00:00.000Z', data: next });
    },
  };
}
