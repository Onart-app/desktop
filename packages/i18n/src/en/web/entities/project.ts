import { workspace } from './workspace.ts';

import type { project as ukSibling } from '../../../uk/web/entities/project.ts';
import type { Words } from '../../../words.ts';

/** The words of `web/entities/project`, in English. */
export const project = {
  collections: 'Collections',
  pinned: 'Pinned',
  loadFailed: 'Collections failed to load',
  retry: 'Try again',
  loading: '…',
  favorites: 'Favorites',
  trash: workspace.look.icons['trash-2'],
  nameLabel: 'Collection name',
  newCollection: 'New collection',
  folderMissing: 'Folder not found',
  line: (name: string): string => `Collection: ${name}`,
  acts: {
    added: (name: string): string => `Collection added: “${name}”`,
    addFailed: 'Collection not created',
    pinned: (name: string): string => `Collection pinned: “${name}”`,
    unpinned: (name: string): string => `Collection unpinned: “${name}”`,
    pinFailed: 'Not pinned',
    unpinFailed: 'Not unpinned',
    renamed: (name: string): string => `Collection renamed: “${name}”`,
    renameFailed: workspace.acts.renameFailed,
    revived: (back: string, was: string): string =>
      `Collection restored as “${back}”: “${was}” is already taken`,
  },
} satisfies Words<typeof ukSibling>;
