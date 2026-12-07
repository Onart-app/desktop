import type { cProjectsPanel as ukSibling } from '../../../uk/web/widgets/c-projects-panel.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-projects-panel`. */
export const cProjectsPanel = {
  selectionName: 'Selection name',
  moreRows: (hidden: number): string => `${String(hidden)} more…`,
  toggle: { show: 'Show collections', hide: 'Hide collections' },
  menu: {
    unpin: 'Unpin',
    pin: 'Pin',
    moveToWorkspace: 'Move to a workspace…',
  },
  relocate: {
    title: (name: string): string => `Change the folder of the collection “${name}”`,
    field: 'Folder with the collection’s files',
    overlap: 'The folder overlaps another collection or the trash',
    noFiles: 'This folder has no frames from the collection',
    anonymous: 'The session’s folder cannot be changed',
    failed: 'The folder was not changed',
    found: (args: { found: number; frames: number; noun: string }): string =>
      `Found ${String(args.found)} of ${String(args.frames)} ${args.noun}`,
    withSidecars: (head: string, failed: number): string =>
      `${head}. Descriptions not updated: ${String(failed)}`,
  },
  place: {
    overlap: 'The location is inside a collection',
    anonymous: 'A session has no location',
    failed: 'The location was not changed',
    changed: 'Location changed',
  },
  deleteCollection: {
    withCounts: (name: string, counts: string): string =>
      `Delete the collection “${name}” permanently: ${counts}?`,
    empty: (name: string): string => `Delete the collection “${name}” permanently?`,
    unknown: (name: string): string =>
      `Delete the collection “${name}” permanently, with everything in it?`,
    done: (name: string): string => `Collection “${name}” deleted`,
    failed: 'The collection was not deleted',
    inTrash: (name: string): string => `Collection “${name}” is in the trash`,
  },
  deleteWorkspace: {
    title: (name: string): string => `Delete the workspace “${name}”?`,
    done: (name: string): string => `Workspace “${name}” deleted`,
    unread: 'The workspace contents could not be read',
    whatToDo: 'What to do with the contents',
    moveToWorkspace: 'Move to a workspace',
    keepCollections: 'Keep the collections',
    intoOne: 'Into one collection',
    how: 'How to move',
    moveTrash: 'Move the trash',
    trashElse: 'Otherwise the frames in the trash will be deleted permanently',
  },
} satisfies Words<typeof ukSibling>;
