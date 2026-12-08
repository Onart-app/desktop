import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { memory } from './memory.ts';
import { cSettingsDisk } from '../widgets/c-settings-disk.ts';
import { project } from './project.ts';

import type { storage as ukSibling } from '../../../uk/web/entities/storage.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/storage`. */
export const storage = {
  title: 'Disk space',
  kinds: {
    diffusion: common.sectionImageModels,
    lora: common.lora,
    llm: common.sectionAssistant,
    helper: memory.view.extraModels,
    engine: memory.engines.title,
    project: project.collections,
    cache: 'Cache and logs',
    trash: 'Trashes',
  },
  onartTakes: 'Onart takes',
  ofDrive: (total: string, drive: string): string => `of ${total} on ${drive}`,
  driveFree: (drive: string, free: string): string => `${drive} ${free} free`,
  onartPart: 'Onart',
  otherFiles: cSettingsDisk.otherFiles,
  freePart: 'Free',
  noAnswer: 'The drive did not answer',
  readOnlyPart: (size: string): string => `${size} of it lies in read-only folders`,
  shortWarning: 'Low space: less than a tenth of the drive is free',
  counting: 'Counting…',
  notCounted: 'Not counted',
  countingRow: 'counting',
  freeable: 'Can be freed',
  nothing: 'nothing',
  oldBuilds: (size: string): string => `Old builds and cache · ${size}`,
  places: {
    wheels: 'Engine downloads',
    cache: 'Studio cache',
    logs: 'Logs',
    backups: 'Database backups',
  },
  trashButton: (size: string): string => `Trash · ${size}`,
  emptyTitle: (size: string): string =>
    `Delete everything in the trashes permanently? ${size} will be freed`,
  emptyConfirm: 'Empty',
  emptied: 'Trashes emptied',
  emptiedLeft: (left: number): string =>
    `Trashes emptied, ${String(left)} ${count('en', left, { one: 'frame', other: 'frames' })} left`,
  emptyFailed: 'Trashes not emptied',
  locks: {
    inUse: 'in use',
    updating: 'updating',
    selfCleaning: 'cleans itself',
    trash: 'trash',
    noOwner: 'unknown to the studio',
  },
} satisfies Words<typeof ukSibling>;
