import { fakeId } from './fake-gallery.ts';

import type { Frame, NoteSummary, TurnListItem } from '@onart/contracts';

/** When the agent’s turns and notes of the gallery tests were made: 14:32 on 17 October 2026, local time. */
const AT = new Date(2026, 9, 17, 14, 32).toISOString();

/** The slice of a frame a turn's group or a note lists. */
const summaryOf = (f: Frame) => ({
  id: f.id,
  status: f.status,
  vote: f.vote,
  comment: f.comment ?? null,
  width: f.width,
  height: f.height,
});

/** The request a set of frames came from, as `turns.list` lists it. */
export const turnFor = (
  frames: Frame[],
  author = 'user',
  notes: NoteSummary[] = [],
): TurnListItem =>
  ({
    turn: {
      id: frames[0]?.turnId,
      kind: 'generate',
      author,
      createdAt: AT,
      prompt: 'a calm teal sea',
      profile: 'standard',
      model: 'stub',
      mode: 'txt2img',
      count: frames.length,
    },
    frames: frames.map(summaryOf),
    jobs: [],
    notes,
  }) as unknown as TurnListItem;

/** A note naming `frames`, written by `agent:claude` at 14:32. */
export const noteOf = (n: number, message: string, frames: Frame[] = []): NoteSummary => ({
  id: fakeId('trn', 500 + n) as NoteSummary['id'],
  author: 'agent:claude',
  createdAt: AT,
  message,
  frames: frames.map(summaryOf),
});
