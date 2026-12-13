import { chainOf, frameTip, workCell } from '../../entities/frame/index.ts';
import { turnTime } from './group-labels.ts';

import type { Frame, ModelInfo } from '@onart/contracts';
import type { FrameCard, InfoNames, PendingEntry, TipRequest } from '../../entities/frame/index.ts';

/** What the card of a finished tile reads besides the frame. */
export interface TileCardFacts {
  /** The project's line, in the views that gather frames of several projects. */
  where?: string | undefined;
  /** What the request set, for the ratio cell. */
  request?: TipRequest | undefined;
  /** The size, where the tile has no room to say it. */
  size?: string | undefined;
  /** The rows of the frame's card (`frames.versions`); the steps read them. */
  rows: readonly Frame[];
  /** `models.list`: it tells a detail pass from a plain generation. */
  models: readonly ModelInfo[];
  /** The work on the card's tile: a procedure's job is the chain's last step, in work. */
  work?: PendingEntry | undefined;
  /** The moment «today» is measured from (the date reads its time alone for a frame made that day). */
  now?: Date;
}

/**
 * The card of a finished tile: the frame's own (`frameTip`) with the date the shown picture was made («14:20» today, «9 груд., 11:42» on
 * another day, as a group head says a request's time) and what was done to it since, one cell a step, the step in work last.
 */
export function tileCard(
  frame: Frame,
  names: InfoNames,
  whole: boolean,
  { where, request, size, rows, models, work, now }: TileCardFacts,
): FrameCard {
  const running = work?.procedure === undefined ? undefined : workCell(frame, work.procedure);
  return frameTip(frame, names, whole, {
    where,
    request,
    size,
    date: turnTime(frame.createdAt, now),
    chain: [...chainOf(frame, rows, models), ...(running === undefined ? [] : [running])],
  });
}
