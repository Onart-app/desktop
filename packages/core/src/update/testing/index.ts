import { AppError } from '@onart/contracts';

import type {
  FeedAnswer,
  FeedQuery,
  ReleaseFeed,
  UpdateCopies,
  UpdateInstallers,
  UpdateRecordKeeper,
  UpdateWork,
} from '../application/ports.ts';
import type { FeedRelease } from '../domain/release.ts';
import type { UpdateWait } from '@onart/contracts';

// The update module's fakes: a feed a test sets the answer of, and that remembers what it was asked.

/** A feed the test controls. */
export interface FakeReleaseFeed extends ReleaseFeed {
  /** What the feed answers to «the latest» from now on. */
  answer(next: FeedAnswer): void;
  /** What the feed answers to the release of `tag` from now on (`not-found` for a tag it was told nothing of). */
  answerTag(tag: string, next: FeedAnswer): void;
  /** Every question the feed was asked, in order (a tag's carries the tag). */
  readonly asked: (FeedQuery & { readonly tag?: string })[];
}

/** A release that counts: the installer and its hash beside it, in the shape the feed names them. */
export const makeFakeFeedRelease = (
  tag: string,
  overrides: Partial<FeedRelease> = {},
): FeedRelease => ({
  tag,
  prerelease: false,
  notes: `Notes of ${tag}`,
  publishedAt: '2026-12-01T10:00:00.000Z',
  assets: [
    { name: `Onart-Setup-${tag.replace(/^v/, '')}.exe`, url: 'https://feed.test/exe', bytes: 1000 },
    {
      name: `Onart-Setup-${tag.replace(/^v/, '')}.exe.sha256`,
      url: 'https://feed.test/sha',
      bytes: 90,
    },
  ],
  ...overrides,
});

/** The ports of the installing act as a test drives them: what holds work, which step fails, and every call in order. */
export interface FakeUpdatePorts {
  readonly work: UpdateWork;
  readonly installers: UpdateInstallers;
  readonly copies: UpdateCopies;
  readonly record: UpdateRecordKeeper;
  /** The release feed of the running version's own release (by tag); a test sets what it answers. */
  readonly feed: FakeReleaseFeed;
  /** The repository the feed is asked about. */
  readonly repo: () => string;
  /** The version that runs: the act's, and the one whose installer is kept as the way back. */
  readonly running: string;
  /** What holds the studio's work now; a test sets it and clears it. */
  holds: UpdateWait[];
  /** The step that fails with the reason named (`details.reason`), or none; it is the new version's installer that fails. */
  failing: { step: 'download' | 'verify' | 'copy'; reason: string } | undefined;
  /** The installer of the running version already kept in the updates folder, or none. */
  kept: string | null;
  /** The fetch of the running version's own installer fails. */
  previousFails: boolean;
  /** Every port call, in order (`download:<version>`, `verify:<version>`, `copy:<version>`, `handed:<to>` and `+<previous>`, `withdrawn`). */
  readonly calls: string[];
  /** Runs once, before the next copy answers (work that arrives while a copy is taken). */
  onCopy: (() => void) | undefined;
  /** The app window has claimed the record (its stop has begun): `withdraw` then leaves it and answers false. */
  claimed: boolean;
}

/** Builds the act's ports: nothing holds work, nothing fails, the installer is `Onart-Setup-<version>.exe`, 0.1.0 runs. */
export const makeFakeUpdatePorts = (): FakeUpdatePorts => {
  const calls: string[] = [];
  const ports: FakeUpdatePorts = {
    holds: [],
    failing: undefined,
    kept: null,
    previousFails: false,
    calls,
    onCopy: undefined,
    claimed: false,
    running: '0.1.0',
    repo: () => 'owner/name',
    feed: makeFakeReleaseFeed({ kind: 'not-found' }),
    work: { holds: () => Promise.resolve([...ports.holds]) },
    installers: {
      download: (release, report) => {
        calls.push(`download:${release.version}`);
        report(release.installer.bytes, release.installer.bytes);
        return release.version === ports.running
          ? previous(release.installer.name)
          : step('download', release.installer.name);
      },
      verify: (release) => {
        calls.push(`verify:${release.version}`);
        return release.version === ports.running ? Promise.resolve() : step('verify', undefined);
      },
    },
    copies: {
      take: (version) => {
        calls.push(`copy:${version}`);
        const once = ports.onCopy;
        ports.onCopy = undefined;
        once?.();
        return step('copy', undefined);
      },
    },
    record: {
      keptFor: () => Promise.resolve(ports.kept),
      handed: (plan) => {
        calls.push(`handed:${plan.to}${plan.previous === null ? '' : `+${plan.previous}`}`);
        return Promise.resolve();
      },
      withdraw: () => {
        calls.push(ports.claimed ? 'withdraw-refused' : 'withdrawn');
        return Promise.resolve(!ports.claimed);
      },
    },
  };
  function previous(name: string): Promise<string> {
    return ports.previousFails
      ? Promise.reject(new AppError('INTERNAL', 'the previous installer could not be fetched'))
      : Promise.resolve(name);
  }
  function step<T>(name: 'download' | 'verify' | 'copy', value: T): Promise<T> {
    return ports.failing?.step === name
      ? Promise.reject(
          new AppError('INTERNAL', `${name} failed`, { details: { reason: ports.failing.reason } }),
        )
      : Promise.resolve(value);
  }
  return ports;
};

/** Builds a feed that first answers `first`. */
export const makeFakeReleaseFeed = (first: FeedAnswer): FakeReleaseFeed => {
  let current = first;
  const tags = new Map<string, FeedAnswer>();
  const asked: FakeReleaseFeed['asked'] = [];
  return {
    latest: (query) => {
      asked.push(query);
      return Promise.resolve(current);
    },
    byTag: (query) => {
      asked.push(query);
      return Promise.resolve(tags.get(query.tag) ?? { kind: 'not-found' });
    },
    answer: (next) => {
      current = next;
    },
    answerTag: (tag, next) => {
      tags.set(tag, next);
    },
    asked,
  };
};
