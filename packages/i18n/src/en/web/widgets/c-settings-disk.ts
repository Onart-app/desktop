import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { memory } from '../entities/memory.ts';
import { project } from '../entities/project.ts';
import { workspace } from '../entities/workspace.ts';

import type { cSettingsDisk as ukSibling } from '../../../uk/web/widgets/c-settings-disk.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-disk`. */
export const cSettingsDisk = {
  listTitle: 'What takes the space',
  listHint: 'Select rows to delete them together',
  listReadOnly: common.pcOnly,
  filters: {
    all: 'All',
    models: common.models,
    engine: memory.engines.title,
    project: project.collections,
    cache: 'Cache',
  },
  otherFiles: 'Other files',
  frames: (n: number): string =>
    `${String(n)} ${count('en', n, { one: 'frame', other: 'frames' })}`,
  files: (n: number): string => `${String(n)} ${count('en', n, { one: 'file', other: 'files' })}`,
  emptyTrashHint: 'Empty the trash',
  selected: (n: number, size: string): string => `Selected ${String(n)} · ${size}`,
  clear: 'Clear',
  readOnly: 'Read-only',
  readOnlyHint: 'Read-only: the studio only reads it',
  period: {
    title: 'Empty the trashes by themselves',
    description: 'Frames in the trash older than this are deleted permanently',
    days: (n: number): string => `${String(n)} ${count('en', n, { one: 'day', other: 'days' })}`,
  },
  notSaved: workspace.look.notSaved,
  deleted: (n: number, size: string): string => `Deleted ${String(n)} · ${size}`,
  trashNote: 'Collections are in the trash: the space is freed when you empty it',
  keptFiles: (n: number): string =>
    `Your files left: ${String(n)} ${count('en', n, { one: 'file', other: 'files' })}`,
  buildAskOne: (name: string): string => `Remove the engine build “${name}”? It cannot be undone`,
  buildAskMany: (n: number): string => `Remove ${String(n)} engine builds? They cannot be undone`,
  refusals: {
    inUse: 'The build is in use',
    busy: 'The engine is updating',
    notOurs: 'Onart did not create this folder',
    failed: workspace.delete.failed,
  },
} satisfies Words<typeof ukSibling>;
