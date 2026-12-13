import { count } from '../../../plural.ts';
import { cUpdateModal } from './c-update-modal.ts';

import type { cSettingsUpdate as ukSibling } from '../../../uk/web/widgets/c-settings-update.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-update`. */
export const cSettingsUpdate = {
  version: (version: string) => `Version ${version}`,
  latest: 'The latest version is installed',
  checkedAt: (time: string) => `Checked at ${time}`,
  checkedOn: (when: string) => `Checked ${when}`,
  unchecked: 'not checked yet',
  checking: 'checking…',
  available: (next: string) => `Version ${next} is available`,
  offline: (at: string | null) =>
    at === null ? 'could not check' : `could not check, last checked ${at}`,
  credits: 'Credits',
  notFound: 'no update found',
  check: 'Check',
  update: 'Update',
  cancel: 'Cancel',
  installing: 'An update is already running',
  notes: (next: string) => `What is new in ${next}`,
  act: {
    preparing: (next: string) => `Starting the update to ${next}`,
    waiting: (next: string, holds: string) =>
      `The update to ${next} is waiting for this to end: ${holds}`,
    downloading: (next: string, percent: number) => `Downloading ${next}: ${String(percent)}%`,
    verifying: (next: string) => `Checking the installer of ${next}`,
    keeping: (running: string, percent: number) =>
      `Keeping version ${running} so you can go back: ${String(percent)}%`,
    copying: cUpdateModal.act.copying,
    stopping: (next: string) => `Installing ${next}: the app closes and opens again by itself`,
    engine: cUpdateModal.act.engine,
    failed: (why: string) => `The update failed: ${why}. Nothing was changed`,
    updated: (to: string) => `Updated to ${to}`,
  },
  holds: {
    frames: (n: number) =>
      `${String(n)} ${count('en', n, { one: 'frame', other: 'frames' })} in the queue`,
    helper: 'a call of the assistant',
    download: 'file downloads',
    engine: 'the engine’s install',
    session: 'the anonymous session with frames',
  },
  failures: {
    'download-failed': 'the installer could not be downloaded',
    'hash-differs': 'the installer is not the file the release names',
    'hash-missing': 'the release gives no checksum for its installer',
    'no-room': 'there is no room on the disk',
    'copy-failed': 'the copies of the database and the settings could not be made',
    'no-shell': 'no app window stopped the studio and ran the installer',
  },
} satisfies Words<typeof ukSibling>;
