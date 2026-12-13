import { count } from '../../../../plural.ts';

import type { hubWords as ukSibling } from '../../../../uk/web/shared/lib/hub-words.ts';
import type { Words } from '../../../../words.ts';

const rateLimited = 'Hugging Face limited the requests';
const denied = 'Hugging Face denied access';
const busy = 'The old version is in use right now';
const hfLock = 'A Hugging Face token is required';

/** The English words of `web/shared/lib/hub-words`. */
export const hubWords = {
  rateLimited,
  denied,
  pickQuant: 'Choose a quant',
  wideSearch: 'Search on Hugging Face',
  countOf: (n: number, whole: number, noun: (k: number) => string): string =>
    `${String(n)} of ${String(whole)} ${noun(whole)}`,
  noNetwork: 'Offline',
  placedByHand: 'placed by hand',
  handTag: 'Placed by hand',
  alsoUsedBy: (labels: string): string => `Also used by: ${labels}`,
  sharedMark: 'shared',
  revealFile: 'Show in folder',
  needsEngineMark: 'The engine needs an update',
  editTag: 'edit',
  recommendedModel: 'Recommended by the studio',
  verifiedAuthor: 'Verified author',
  recommendedFile: 'Recommended',
  diskSizeHint: 'Space on disk',
  downloadedFiles: 'Downloaded',
  recommendedSort: 'Recommended',
  readLicense: 'Read',
  noLicense: 'No license',
  sourceKeysTitle: 'Source keys',
  noKeysStored: 'Not added',
  hidden: (rows: string): string => `${rows} hidden`,
  listFrom: (when: string): string => `saved list from ${when}`,
  updatedToday: (clock: string): string => `updated at ${clock}`,
  updatedOn: (day: string): string => `updated ${day}`,
  until: (when: string): string => `until ${when}`,
  updateFailed: 'Could not update: try again',
  likes: (n: number, shown: string): string =>
    `${shown} ${count('en', n >= 1000 ? 5 : n, { one: 'like', other: 'likes' })}`,
  downloads: (n: number, shown: string): string =>
    `${shown} ${count('en', n >= 1000 ? 5 : n, { one: 'download', other: 'downloads' })}`,
  releaseHint: (date: string): string => `Release date: ${date}`,
  failure: {
    'low-disk': 'Not enough disk space: free some space and try again',
    http: 'The server refused: try again later',
    network: 'The connection dropped: try again',
    integrity: 'The file failed verification: download it again',
    io: 'Could not write the file to the disk: check the drive and try again',
    exists: 'A file with that name already exists',
    denied,
    outdated: 'The old version cannot be replaced',
    busy,
  } as Readonly<Record<string, string>>,
  refusals: {
    'low-disk': 'Not enough space: free some space on the drive',
    'no-model-root': 'The models folder is not set: set it in settings',
    path: 'Unusual file path',
    offline: 'No network: check the connection and try again',
    'rate-limited': rateLimited,
    outdated: 'A different version is on disk',
    busy,
    gated: hfLock,
    denied,
    stopping: 'The studio is stopping',
  },
  keys: {
    huggingface: {
      lock: hfLock,
      need: 'A Hugging Face token is required to download',
      make: 'Create a token',
      add: 'Add a token',
      cell: 'Hugging Face token',
      refused: 'The token was not accepted',
    },
    civitai: {
      lock: 'A Civitai key is required',
      need: 'Models may fail to download until you add your own Civitai key',
      make: 'Create a key',
      add: 'Add a key',
      cell: 'Civitai key',
      refused: 'The key was not accepted',
    },
  },
} satisfies Words<typeof ukSibling>;
