import type { queueActions as ukSibling } from '../../../uk/web/features/queue-actions.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/features/queue-actions`. */
export const queueActions = {
  alreadyDone: 'Already done',
  queueCleared: 'Queue cleared',
  clearFailed: 'Could not clear the queue',
  llmCancelFailed: 'Could not cancel the request',
  pauseFailed: 'Could not pause',
  resumeFailed: 'Could not resume',
  turnCancelled: 'Request cancelled',
  frameCancelled: 'Frame cancelled',
  cancelFailed: 'Could not cancel',
  framesLowered: (frames: string): string => `${frames} cancelled`,
  moreFailed: 'Could not add frames',
  skipFailed: 'Could not skip the steps',
  skipRefused: {
    notRunning: 'The frame is not being drawn now',
    notSampling: 'No steps are running now',
    tooEarly: 'No step is done yet',
    lastStep: 'The last step is running',
  },
} satisfies Words<typeof ukSibling>;
