/** What a finger did on a frame's tile: a short tap, or a rest long enough to be a long press. */
export type TileGesture = 'tap' | 'long-press';

/** What the gallery does with a finger's gesture: open the frame, select it alone, add or remove it, or nothing. */
export type TileIntent = 'open' | 'select' | 'toggle' | 'none';

/** What the selection looks like to the tile that was touched. */
export interface TileTouchState {
  /** A finger is building a selection (it began with a long press and is not yet empty). */
  selecting: boolean;
  /** The touched frame is selected. */
  here: boolean;
}

/**
 * The meaning of a finger on a tile: outside a selection a tap opens the frame and a long
 * press selects it alone; while a finger is selecting, a tap adds or removes the frame and a long press adds it (a frame
 * already selected stays: the way out of a selection is a tap). The same for the «Кошик» tiles.
 */
export function touchIntent(gesture: TileGesture, state: TileTouchState): TileIntent {
  if (gesture === 'tap') {
    return state.selecting ? 'toggle' : 'open';
  }
  if (!state.selecting) {
    return 'select';
  }
  return state.here ? 'none' : 'toggle';
}
