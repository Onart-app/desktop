import { AppError } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { hubModelId, modelFiles } from '../domain/hub-repo.ts';
import { viewHubRepo } from '../domain/hub-verdict.ts';
import { readHeaders } from './hub-page.ts';
import { keyOf, PAGE_FILES } from './hub-view.ts';

import type { DiffusionRepoLoader } from './hub-loader.ts';
import type { DiffusionHubClient } from './hub-ports.ts';
import type { JudgeDeps } from './hub-view.ts';
import type { MemoryBudget } from '../domain/catalog-row.ts';
import type { HubFileVerdict } from '../domain/hub-verdict.ts';
import type { DownloadableFile, HubRepoRaw } from '../../hub/index.ts';
import type { Clock } from '../../system/index.ts';
import type { HubInstall, LocalRead } from '@onart/contracts';

/** What a press on «Встановити» asks: the repo, the commit its page was read at, the file when the page names one, and the PC's memory. */
export interface HubInstallInput {
  readonly repo: string;
  readonly revision: string;
  readonly file?: string | undefined;
  readonly budget: MemoryBudget;
}

/** The model a repo makes and the record that makes it. */
export interface HubInstallPlan {
  readonly id: string;
  readonly record: HubInstall;
}

/** What the planner reads besides the families: the repo at its commit, its headers, the clock and the record the repo already has. */
export interface HubInstallDeps extends JudgeDeps {
  readonly client: DiffusionHubClient;
  readonly clock: Clock;
  /** The record of an installed repo, or `undefined`: a repo has one file at a time. */
  readonly installed: (repo: string) => HubInstall | undefined;
}

/** The file that runs, its verdict and the header it was judged by. */
interface Judged {
  readonly main: HubFileVerdict;
  readonly folder: NonNullable<HubFileVerdict['folder']>;
  readonly read: LocalRead;
}

/** The repo as it stands now, never from the cache: refused when it asks a token the studio has not or has moved on from `revision`. */
async function freshRepo(
  deps: HubInstallDeps,
  asked: string,
  revision: string,
): Promise<HubRepoRaw> {
  const detail = await deps.client.repo(asked);
  if (keyOf(detail, deps.keySet) !== undefined) {
    throw conflictRefusal('gated', `${detail.id} asks a token that is not stored`, {
      repo: detail.id,
    });
  }
  if (detail.sha !== revision) {
    throw conflictRefusal(
      'stale',
      `${detail.id} has moved on since its page was read: open the page again`,
      { repo: detail.id, revision },
    );
  }
  return detail;
}

/** The file of the repo `path` names, or `undefined` for no `path`. @throws {AppError} `NOT_FOUND` for a path the repo lacks. */
function namedFile(
  repo: string,
  files: readonly DownloadableFile[],
  path: string | undefined,
): DownloadableFile | undefined {
  const found = files.find((one) => one.path === path);
  if (path !== undefined && found === undefined) {
    throw new AppError('NOT_FOUND', `${repo} has no model file "${path}"`, {
      details: { repo, file: path },
    });
  }
  return found;
}

/**
 * The file the press installs and how it reads: `file` when the page names one, else the file the repo stands for. Its header is read
 * now, and it must run.
 */
async function judgedFile(
  deps: HubInstallDeps,
  loader: DiffusionRepoLoader,
  detail: HubRepoRaw,
  input: Pick<HubInstallInput, 'revision' | 'file' | 'budget'>,
): Promise<Judged> {
  const family = deps.family();
  const files = modelFiles(detail, family.minModelBytes);
  const target = namedFile(detail.id, files, input.file);
  const reads = await readHeaders(
    loader,
    detail,
    input.revision,
    target === undefined ? files.slice(0, PAGE_FILES) : [target],
  );
  const view = viewHubRepo({
    id: hubModelId(detail.id),
    repo: detail,
    detailed: true,
    read: (one) => reads.get(one.sha256),
    family,
    budget: input.budget,
  });
  const main =
    target === undefined ? view.main : view.files.find((one) => one.file.path === target.path);
  const read = main === undefined ? undefined : reads.get(main.file.sha256);
  if (main?.state !== 'runs' || main.folder === undefined || read === undefined) {
    throw conflictRefusal(
      'not-runnable',
      main?.reason ?? view.reason ?? `${detail.id} has no file that runs`,
      { repo: detail.id, ...(main === undefined ? {} : { file: main.file.path }) },
    );
  }
  return { main, folder: main.folder, read };
}

/**
 * Judges what a press installs, writes nothing. It reads the repo again (never from the cache) and refuses `stale` when its commit is not
 * the one the page was read at, so a file of another commit than the one judged is never fetched; the file is the page's own pick, or the
 * one named, and must run; the hash of the record is the repo's LFS sha256 at that commit, which the download verifies.
 * @throws {AppError} `CONFLICT` with `details.reason` `gated` (the repo asks a token the studio has not), `stale`, `not-runnable`
 * (the file or the repo does not run) or `installed` (another file of the repo is installed: remove it first); `NOT_FOUND` for a file the repo lacks.
 */
export function makeHubInstallPlan(
  deps: HubInstallDeps,
  loader: DiffusionRepoLoader,
): (input: HubInstallInput) => Promise<HubInstallPlan> {
  return async (input) => {
    const detail = await freshRepo(deps, input.repo, input.revision);
    const { main, folder, read } = await judgedFile(deps, loader, detail, input);
    const held = deps.installed(detail.id);
    if (held !== undefined && (held.path !== main.file.path || held.sha256 !== main.file.sha256)) {
      throw conflictRefusal(
        'installed',
        `${detail.id} has ${held.path} installed: remove it before installing another file of the repo`,
        { repo: detail.id, file: held.path },
      );
    }
    return {
      id: hubModelId(detail.id),
      record: {
        repo: detail.id,
        revision: input.revision,
        path: main.file.path,
        bytes: main.file.bytes,
        sha256: main.file.sha256,
        folder,
        read,
        at: deps.clock.now().getTime(),
      },
    };
  };
}
