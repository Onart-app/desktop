import { plural } from '../shared/lib/plural.ts';

import type { cGallery as ukSibling } from '../../../uk/web/widgets/c-gallery.ts';
import type { Words } from '../../../words.ts';

/** The English names of the months, for a day's heading (“6 November”). */
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** The English words of `web/widgets/c-gallery`. */
export const cGallery = {
  author: {
    head: 'Author',
    all: 'All authors',
    lead: 'Mine',
    agent: 'Agent',
    onlyLead: 'Mine only',
    onlyAgent: 'Agent only',
  },
  vote: {
    head: 'Frames',
    liked: 'Liked',
    disliked: 'Disliked',
    result: {
      all: 'All frames',
      unvoted: 'Not rated',
      like: 'Liked only',
      dislike: 'Disliked only',
      notDislike: 'Hide disliked',
      notLike: 'Hide liked',
      voted: 'Rated',
    },
  },
  view: {
    head: 'View',
    rows: 'Rows',
    tiles: 'Tiles',
    showRows: 'Show as rows',
    showTiles: 'Show as tiles',
  },
  toolbar: {
    label: 'Gallery view',
    filter: 'Filter',
    sessionTitle: 'Created',
    emptyTrash: 'Empty trash',
  },
  addDoor: {
    add: 'Add image',
    busy: 'Uploading…',
    drop: 'Add to gallery',
  },
  groupHead: {
    noPrompt: 'No prompt',
    uploaded: (count: number): string => `Uploaded, ${String(count)} ${plural.frame(count)}`,
  },
  day: {
    today: 'Today',
    yesterday: 'Yesterday',
    date: (day: number, month: number): string => `${String(day)} ${MONTHS[month] ?? ''}`,
  },
  note: {
    less: 'Less',
    more: 'More',
    openFrame: 'Open frame',
  },
  pending: {
    moreQueued: (more: number): string => `${String(more)} more in the queue`,
    more: (more: number): string => `${String(more)} more`,
    stateStep: (state: string, step: number, steps: number): string =>
      `${state}, step ${String(step)} of ${String(steps)}`,
    frame: (nth: number, total: number): string => `frame ${String(nth)} of ${String(total)}`,
  },
  selection: {
    label: 'Selected frames',
    count: (count: number): string => `${String(count)} selected`,
    clear: 'Clear selection',
  },
  tile: {
    comment: 'Comment',
    commentWith: (comment: string): string => `Comment: ${comment}`,
    menu: 'Frame menu',
    inTrash: 'in trash',
    liked: 'liked',
    disliked: 'disliked',
    commented: 'with a comment',
    versions: (versions: number): string => `Versions: ${String(versions)}`,
  },
  reading: 'Reading the image',
  revealMissing: 'Frame not found in the collection',
  dragFailed: 'Could not drag the frame',
  cancelRequest: (frames: number): string => `Cancel request (${String(frames)})`,
  empty: {
    trash: 'The trash is empty',
    collection: 'No frames in the selection yet',
    favorites: 'No favorites yet',
    found: 'Nothing found',
    disliked: 'No disliked frames yet',
    liked: 'No liked frames yet',
    agent: 'No agent frames yet',
    project: 'No frames yet',
  },
} satisfies Words<typeof ukSibling>;
