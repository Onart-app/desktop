import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';

import { makeMoveGallery } from '../projects/index.ts';
import {
  eventsOfType,
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryFolderDisk,
  makeMemoryGalleryFiles,
  makeMemoryGalleryQueue,
  makeMemoryGalleryStore,
  makeMemoryMoveJournal,
  makeMemoryProjects,
  settle,
} from './index.ts';

import type { MoveJournalEntry } from '../folders/index.ts';
import type { FolderRefusal } from '../projects/index.ts';
import type { Project, StudioEvent } from '@onart/contracts';

/** A project whose output root is `root`. */
export const project = (slug: string, root: string): Project => ({
  id: `prj_${slug.padEnd(10, '0').slice(0, 10)}`,
  slug,
  name: slug,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: pathPairFromWindows(root),
  createdAt: '2026-10-17T08:00:00.000Z',
});

/** The text of a sidecar whose image is `image`. */
export const sidecar = (image: string): string =>
  JSON.stringify({ id: 'frm_1', files: { image: pathPairFromWindows(image) } });

/** The gallery the world starts in, and the folder it moves to. */
export const OLD = 'E:\\Gallery';
export const NEW = 'F:\\Moved';

/**
 * The gallery move over in-memory files: `fern` and `side` lie in {@link OLD}, `away` elsewhere. `extra` adds files to the disk;
 * `state.judge` makes the new folder refused, `state.saveFails` makes saving it as the default fail.
 */
export const moveGalleryWorld = (
  options: {
    projects?: Project[];
    extra?: Record<string, string>;
    /** What the last run left in the move's journal. */
    journal?: MoveJournalEntry;
  } = {},
) => {
  const projects = makeMemoryProjects();
  for (const one of options.projects ?? [
    project('fern', `${OLD}\\fern`),
    project('side', `${OLD}\\side`),
    project('away', 'D:\\away'),
  ]) {
    projects.insert(one);
  }
  const files = makeMemoryGalleryFiles({
    [`${OLD}\\fern\\t\\a.png`]: 'png-a',
    [`${OLD}\\fern\\t\\a.json`]: sidecar(`${OLD}\\fern\\t\\a.png`),
    [`${OLD}\\fern\\t\\b.png`]: 'png-b!',
    [`${OLD}\\side\\_refs\\r.png`]: 'ref',
    'D:\\away\\t\\z.png': 'z',
    ...options.extra,
  });
  const store = makeMemoryGalleryStore({ frames: 3, assets: 1 });
  const queue = makeMemoryGalleryQueue();
  const clock = makeFixedClock('2026-10-17T08:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const saved: string[] = [];
  const failures: unknown[] = [];
  const state = { judge: undefined as FolderRefusal | undefined, saveFails: false };
  const disk = makeMemoryFolderDisk((path) => {
    files.remove(path);
  });
  const journal = makeMemoryMoveJournal(options.journal);
  const gallery = makeMoveGallery({
    projects,
    files,
    store,
    disk,
    journal,
    queue,
    bus,
    clock,
    gallery: () => OLD,
    judge: () => state.judge,
    saveGallery: (folder) => {
      if (state.saveFails) {
        return Promise.reject(new Error('disk said no'));
      }
      saved.push(folder);
      return Promise.resolve();
    },
    onFailure: (error) => {
      failures.push(error);
    },
  });
  const events = (): StudioEvent[] => eventsOfType(bus, 'gallery.move');
  /** Lets the background copy run to its end; throws when it is still moving. */
  const finished = async (): Promise<void> => {
    await settle();
    if (gallery.status().state === 'moving') {
      throw new Error('the gallery move did not finish');
    }
  };
  return {
    gallery,
    files,
    store,
    disk,
    journal,
    queue,
    projects,
    bus,
    saved,
    failures,
    state,
    events,
    finished,
  };
};
