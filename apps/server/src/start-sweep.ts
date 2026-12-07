import { join } from 'node:path';

import { sweepOldBuilds } from '@onart/core';
import { sweepLlamaWork, sweepRemoteOutputs } from '@onart/infra';

import { enginesRootOf } from './engine-home.ts';
import { sweepScratch } from './leftovers.ts';
import { remoteEngineDirs } from './remote-keyed-engines.ts';

import type { StudioConfig } from './config.ts';
import type { ScratchPlaces } from './leftovers.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { PlaceList, RemoveBuild } from '@onart/core';
import type { Logger } from 'pino';

/** What {@link sweepAtStart} works on. */
export interface StartSweep {
  readonly places: PlaceList;
  /** The removal act of the disk section: the only way a build goes. */
  readonly removeBuild: RemoveBuild;
  /** The config in force now: the engines' root (where llama.cpp's work folders are) and the data folder move live. */
  readonly config: () => StudioConfig;
  readonly layout: RuntimeLayout;
  /** Whether an install, update or sync of either engine works now. */
  readonly engineBusy: () => boolean;
  readonly log: Logger;
}

/** The scratch places of the studio's processes in the config now in force. */
const scratchOf = ({ config, layout }: StartSweep): ScratchPlaces => ({
  scratch: layout.scratch(config().dataDir),
  readerDir: join(config().dataDir, 'cache', 'process-reader'),
  version: layout.version,
  now: Date.now(),
});

/** The moment this process started (epoch ms): a picture written since belongs to a job of this run. */
const processStartedAt = (): number => Date.now() - process.uptime() * 1000;

/**
 * How many leftover pictures went from the output folders of the providers' engines in the config now in force: only those
 * written before this process started, as the sweep runs in the background beside the jobs this run takes up.
 */
const sweepRemotePictures = async (config: StudioConfig): Promise<number> => {
  const bornBefore = processStartedAt();
  let removed = 0;
  for (const folder of remoteEngineDirs(config)) {
    removed += await sweepRemoteOutputs(folder, bornBefore);
  }
  return removed;
};

/**
 * What the studio made and no longer needs, removed once at its start and in the background, so the start waits for none of it:
 * every old engine build in state `free` (through the removal act), the work folders a crash left in the engines' root, the
 * pictures a crash left in the output folder of each provider's engine (named as a job's picture, no frame takes one), and the
 * scratch places of its processes. While an install, update or sync works nothing is removed. It never throws: a failure is logged
 * at `warn` and the next start tries again. His data is not here: the trash, a resumable `.part` download and the projects have
 * their own rules.
 */
export const sweepAtStart = async (sweep: StartSweep): Promise<void> => {
  const { log } = sweep;
  try {
    if (sweep.engineBusy()) {
      log.info('the start sweep waits for the next start: an engine install, update or sync works');
      return;
    }
    const workFolders = await sweepLlamaWork(enginesRootOf(sweep.config(), sweep.layout));
    const builds = await sweepOldBuilds(sweep.places, sweep.removeBuild);
    const remotePictures = await sweepRemotePictures(sweep.config());
    const scratch = await sweepScratch(scratchOf(sweep));
    log.info(
      {
        builds: builds.removed.map(({ path }) => path),
        kept: builds.removed.filter(({ kept }) => kept.files > 0),
        refused: builds.refused,
        workFolders,
        remotePictures,
        scratch,
      },
      'what the studio made and no longer needs was removed',
    );
    for (const { path, error } of builds.failed) {
      log.warn(
        { err: error, path },
        'an old engine build could not be removed; the next start tries again',
      );
    }
  } catch (error) {
    log.warn({ err: error }, 'the start sweep could not run; the next start tries again');
  }
};
