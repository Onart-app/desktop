import { fractionPercent } from '../../../shared/lib/index.ts';

/** What a working tile knows that decides its chip and its middle. */
export interface WorkFacts {
  /** The request makes more than one frame. */
  several: boolean;
  /** The engine's progress of the frame in front, 0 to 1, or `null` while it does not count. */
  progress: number | null;
  /** The frame in front can be ended early now (`skipOffered`). */
  skip: boolean;
  /** A live picture is on screen. */
  picture: boolean;
}

/** Which parts the working tile draws. */
export interface WorkView {
  /** The chip's «N / M». */
  place: boolean;
  /** The chip's progress as a whole percent, or `null` when the engine does not count. */
  percent: number | null;
  /** The chip's second part is the state word (a picture and no count). */
  stateInChip: boolean;
  /** The tile's middle says the state word (no picture); nothing stands over a live picture. */
  stateInMiddle: boolean;
  /** The thin bar stands above the chip's row (the engine counts and there is no picture). */
  bar: boolean;
  /** The square skip button stands at the chip's right end. */
  skip: boolean;
  /** Any chip at all: with no part to show there is none. */
  chip: boolean;
}

/**
 * Which parts of the working tile are drawn: the chip's «N / M» only for a request of several frames, then the progress while the
 * engine counts, else (a picture and no count) the state word; the middle's state word only while there is no picture; the skip button
 * at the chip's right end while the frame can be ended early. A box that is
 * too narrow for a part drops it by its own width, not here.
 */
export function workView(facts: WorkFacts): WorkView {
  const percent = facts.progress === null ? null : fractionPercent(facts.progress);
  const stateInChip = percent === null && facts.picture;
  return {
    place: facts.several,
    percent,
    stateInChip,
    stateInMiddle: !facts.picture,
    bar: percent !== null && !facts.picture,
    skip: facts.skip,
    chip: facts.several || percent !== null || stateInChip || facts.skip,
  };
}
