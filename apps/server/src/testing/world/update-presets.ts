/**
 * The release repository in the world: a fake feed that never reaches GitHub, and a fake installer and copy the act runs over.
 * `update/newer` has a newer release with its notes and both files, `update/current` the running version's own, `update/offline` cuts
 * the feed, `update/not-found` a repository with no release. Each preset asks the studio to check at once, as «Перевірити» does.
 * `update/apply` presses «Оновити» as the PC would: `?hold=download|verify|keep|copy` stops the act in that step (`keep` is the fetch of the running version’s own installer for the way back) until `update/release`,
 * `?fail=<reason>` makes it fail there (`hash-differs`, `download-failed`, `no-room`, `copy-failed`), and with neither the act goes on to
 * the hand-over. To see the act waiting for work, run `diffusion/hold-download` (or a running job) before it.
 */
import { AppError, UPDATE_FAILURES } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { parseVersion } from '@onart/core';
import { makeFakeFeedRelease } from '@onart/core/testing';

import type { UpdateFailure } from '@onart/contracts';
import type { FeedAnswer, ReleaseFeed, UpdateCopies, UpdateInstallers } from '@onart/core';
import type { Preset } from './presets.ts';

/** What the world's feed answers. */
export type WorldFeedMode = 'newer' | 'current' | 'offline' | 'not-found';

/** The steps of the act the world can hold or fail. */
export type WorldUpdateStep = 'download' | 'verify' | 'copy' | 'keep';

/** The step each failure belongs to. */
const STEP_OF: Readonly<Record<UpdateFailure, WorldUpdateStep>> = {
  'download-failed': 'download',
  'hash-differs': 'verify',
  'hash-missing': 'verify',
  'no-room': 'copy',
  'copy-failed': 'copy',
  'no-shell': 'copy',
};

/** The world's feed, its fake installer and copy, and the switches a preset flips under them. */
export interface WorldUpdateFeed extends ReleaseFeed {
  /** Changes what the feed answers from the next check. */
  mode(next: WorldFeedMode): void;
  /** Changes the shape of the notes the newer release carries, from the next check. */
  notes(next: WorldNotes): void;
  /** Holds the act in `step` until {@link WorldUpdateFeed.release}, or lets it run (`undefined`). */
  hold(step: WorldUpdateStep | undefined): void;
  /** Makes the act fail with `reason` in the step it belongs to, or none (`undefined`). */
  fail(reason: UpdateFailure | undefined): void;
  /** Lets a held act go on. */
  release(): void;
  /** The installer and its check, which touch no disk and no network. */
  readonly installers: UpdateInstallers;
  /** The copies, which touch nothing. */
  readonly copies: UpdateCopies;
}

const NOTES = `Faster previews and a quieter queue.

- The settings keep their place when the window is resized.
- A download that stops now says why.
- Smaller installer.`;

/** The shapes of the newer release's notes a preset can ask for: the plain ones above, both language sections, one, none, a long body. */
export type WorldNotes = 'plain' | 'both' | 'one' | 'none' | 'long';

const SECTION_UK = `- Кадрування в нижній панелі перегляду.
- Завантаження, що зупинилося, тепер каже чому.
- **Менший** інсталятор, [про зміни](https://example.com/changes).`;

const SECTION_EN = `- Crop in the viewer's bottom bar.
- A download that stops now says why.
- **Smaller** installer, [what changed](https://example.com/changes).`;

/** The notes of each shape. */
const NOTES_OF: Readonly<Record<WorldNotes, string>> = {
  plain: NOTES,
  both: `## Українська\n${SECTION_UK}\n\n## English\n${SECTION_EN}\n`,
  one: `## English\n${SECTION_EN}\n`,
  none: '',
  long: `## Українська\n### Нове\n${Array.from({ length: 14 }, () => SECTION_UK).join('\n')}\n\n## English\n### New\n${Array.from({ length: 14 }, () => SECTION_EN).join('\n')}\n`,
};

/** The size the fake installer reports, in bytes: the download shows a share of it. */
const INSTALLER_BYTES = 200 * 1024 * 1024;

/** The release a newer feed names: the running version with its minor raised, so it is newer at any version. */
const newerTagOf = (running: string): string => {
  const version = parseVersion(running);
  if (version === undefined) {
    throw new Error(`the running version ${running} is not a semver`);
  }
  return `v${String(version.major)}.${String(version.minor + 1)}.0`;
};

/** Builds the world's feed for the running version: its own release at rest, a newer one on demand. */
export const makeWorldUpdateFeed = (running: string): WorldUpdateFeed => {
  let mode: WorldFeedMode = 'current';
  let notes: WorldNotes = 'plain';
  let holding: WorldUpdateStep | undefined;
  let failing: UpdateFailure | undefined;
  let open: (() => void) | undefined;

  /** Stops in `step` while it is held (an abort of the act ends the wait), and fails there when a failure is set for it. */
  const step = async (name: WorldUpdateStep, signal: AbortSignal): Promise<void> => {
    if (holding === name) {
      await new Promise<void>((resolve, reject) => {
        open = resolve;
        signal.addEventListener('abort', () => {
          reject(signal.reason as Error);
        });
      });
    }
    if (failing !== undefined && STEP_OF[failing] === name) {
      throw new AppError('INTERNAL', `the world's ${name} fails`, { details: { reason: failing } });
    }
  };

  return {
    mode: (next) => {
      mode = next;
    },
    notes: (next) => {
      notes = next;
    },
    hold: (next) => {
      holding = next;
    },
    fail: (next) => {
      failing = next;
    },
    release: () => {
      holding = undefined;
      open?.();
      open = undefined;
    },
    installers: {
      // the installer of the running version, fetched to be kept as the way back, is a step of its own
      download: async (release, report, signal) => {
        report(Math.floor(INSTALLER_BYTES * 0.4), INSTALLER_BYTES);
        await step(release.version === running ? 'keep' : 'download', signal);
        report(INSTALLER_BYTES, INSTALLER_BYTES);
        return release.installer.name;
      },
      verify: (release, signal) =>
        release.version === running ? Promise.resolve() : step('verify', signal),
    },
    copies: { take: () => step('copy', new AbortController().signal) },
    byTag: ({ tag }): Promise<FeedAnswer> =>
      Promise.resolve(
        tag === `v${running}`
          ? { kind: 'release', release: makeFakeFeedRelease(tag, { notes: NOTES }) }
          : { kind: 'not-found' },
      ),
    latest: (): Promise<FeedAnswer> => {
      if (mode === 'offline') {
        return Promise.resolve({ kind: 'unreachable' });
      }
      if (mode === 'not-found') {
        return Promise.resolve({ kind: 'not-found' });
      }
      const tag = mode === 'current' ? `v${running}` : newerTagOf(running);
      return Promise.resolve({
        kind: 'release',
        release: makeFakeFeedRelease(tag, { notes: mode === 'current' ? NOTES : NOTES_OF[notes] }),
      });
    },
  };
};

/** A preset that sets the feed's mode and checks. */
const asks = (mode: WorldFeedMode, about: string): Preset => ({
  about,
  run: async (world, query) => {
    world.update.mode(mode);
    const shape = query.get('notes');
    world.update.notes(
      (Object.keys(NOTES_OF) as WorldNotes[]).find((one) => one === shape) ?? 'plain',
    );
    const status = await world.client.update.check();
    return { problem: status.problem, available: status.available?.version ?? null };
  },
});

/** The state the act comes to rest in for the switches of `apply`: the held step, the failure, or the hand-over. */
const restOf = (hold: WorldUpdateStep | null, fail: UpdateFailure | null): string => {
  if (fail !== null) return 'failed';
  const held = {
    download: 'downloading',
    verify: 'verifying',
    copy: 'copying',
    keep: 'keeping',
  } as const;
  return hold === null ? 'stopping' : held[hold];
};

/** `update/apply`: presses «Оновити» and answers the act where it rests (waiting for work counts as rest). */
const apply: Preset = {
  about:
    'Presses «Оновити» on the newer release the check found: `?hold=download|verify|keep|copy` stops the act in that step (`keep` is the fetch of the running version’s own installer for the way back) until `update/release`, `?fail=hash-differs|hash-missing|download-failed|no-room|copy-failed` fails it there; with neither it goes on to the hand-over (the row says the app closes). The act waits while the studio has work (try `diffusion/hold-download` first). Answers the act',
  run: async (world, query) => {
    const hold = query.get('hold') as WorldUpdateStep | null;
    const fail = UPDATE_FAILURES.find((one) => one === query.get('fail')) ?? null;
    world.update.hold(hold ?? undefined);
    world.update.fail(fail ?? undefined);
    world.update.mode('newer');
    await world.client.update.check();
    await world.client.update.apply();
    const rest = restOf(hold, fail);
    await waitFor(async () => {
      const { act } = await world.client.update.status();
      return act.state === rest || (act.state === 'waiting' && act.holds.length > 0);
    }, `the act at ${rest}`);
    return (await world.client.update.status()).act;
  },
};

/** The presets of this file (spread into `PRESETS`). */
export const UPDATE_PRESETS: Readonly<Record<string, Preset>> = {
  'update/newer': asks(
    'newer',
    'A newer release (the running version with its minor raised) with its notes and both files stands: the update row, the gear’s dot and the top bar’s update button show it, and the update modal opens once. `?notes=both|one|none|long` shapes the notes (both language sections, the English one only, none, a long body)',
  ),
  'update/current': asks(
    'current',
    'The running version is the newest: the row says it is the latest',
  ),
  'update/offline': asks(
    'offline',
    'The release repository cannot be reached: the row says it could not check, with the time of the last good check',
  ),
  'update/not-found': asks(
    'not-found',
    'The repository, or a release in it, is not there: the row names the repository',
  ),
  'update/apply': apply,
  'update/release': {
    about: 'Lets an act that `update/apply?hold=…` stopped go on; answers the act',
    run: async (world) => {
      world.update.release();
      return (await world.client.update.status()).act;
    },
  },
};
